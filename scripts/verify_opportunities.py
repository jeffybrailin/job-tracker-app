#!/usr/bin/env python3
"""Grow Track Opportunity Health Agent.

Checks whether stored application links still resolve. It does not submit
forms, log in, solve CAPTCHA, or mark a vacancy closed because a request
failed. Run overlap is rejected while another run is still marked running.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import os
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from ingest.health import classify_health, page_asks_for_captcha, unchanged_health
from ingest.registry import rest_json

USER_AGENT = "GrowTrackHealthCheck/1.0"
TIMEOUT = 12
MAX_BYTES = 200_000
MAX_REDIRECTS = 4
MULTI_PART_SUFFIXES = (".co.uk", ".ac.uk", ".edu.au", ".com.au", ".co.jp", ".edu.sa", ".ac.in", ".co.in")
# DNS64 synthesizes public IPv4 hosts as 64:ff9b::/96. That prefix is reserved,
# but the embedded IPv4 is the address that must be checked.
NAT64 = ipaddress.ip_network("64:ff9b::/96")


def address_is_blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip in NAT64:
        return address_is_blocked(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF))
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_unspecified
        or ip.is_reserved
        or not ip.is_global
    )


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def credentials() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.")
    return url, key


def registrable(host: str) -> str:
    host = host.lower().strip(".")
    for suffix in MULTI_PART_SUFFIXES:
        if host.endswith(suffix):
            labels = host[: -len(suffix)].split(".")
            return f"{labels[-1]}{suffix}" if labels else host
    labels = host.split(".")
    if len(labels) <= 2:
        return host
    return ".".join(labels[-2:])


def public_host_problem(host: str) -> str | None:
    lowered = host.lower().strip(".")
    if lowered in {"localhost", "metadata.google.internal", "metadata.google"} or lowered.endswith((".localhost", ".local", ".internal")):
        return "That address is not a public website."
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(lowered, 443)}
    except socket.gaierror:
        return "The host name did not resolve."
    for address in addresses:
        try:
            ip = ipaddress.ip_address(address)
        except ValueError:
            return "The host name did not resolve to a public address."
        if address_is_blocked(ip):
            return "That address is not a public website."
    return None


def public_url_problem(value: str) -> str | None:
    parsed = urllib.parse.urlparse(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        return "Only public https links are checked."
    return public_host_problem(parsed.hostname)


def provider_probe(apply_url: str) -> tuple[bool | None, str | None]:
    parsed = urllib.parse.urlparse(apply_url)
    host = (parsed.hostname or "").lower()
    parts = [part for part in parsed.path.split("/") if part]
    target = None
    if host.endswith("greenhouse.io") and len(parts) >= 3 and parts[-2] == "jobs":
        target = f"https://boards-api.greenhouse.io/v1/boards/{parts[0]}/jobs/{parts[-1]}"
    elif host.endswith("lever.co") and len(parts) >= 2:
        target = f"https://api.lever.co/v0/postings/{parts[0]}/{parts[1]}"
    elif host.endswith("smartrecruiters.com") and "postings" in parts:
        company = parts[0]
        posting = parts[-1]
        target = f"https://api.smartrecruiters.com/v1/companies/{company}/postings/{posting}"
    if not target:
        return None, None
    fetched = fetch(target, None)
    if fetched.get("timedOut") or fetched.get("networkError") or fetched.get("httpStatus") is None:
        return None, None
    if fetched.get("httpStatus") == 200 and fetched.get("redirect") != "suspicious":
        return True, "provider_api"
    if fetched.get("httpStatus") == 404:
        return False, "provider_api"
    return None, None


class CheckedRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = MAX_REDIRECTS

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        problem = public_url_problem(newurl)
        if problem:
            raise urllib.error.HTTPError(newurl, code, problem, headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url: str, etag: str | None) -> dict:
    problem = public_url_problem(url)
    if problem:
        return {"httpStatus": None, "bodyText": "", "finalUrl": None, "redirect": "none", "etag": None, "failure": problem, "timedOut": False, "networkError": False, "captcha": False, "method": "rejected"}
    opener = urllib.request.build_opener(CheckedRedirect)
    headers = {"User-Agent": USER_AGENT, "Accept": "text/html,application/json;q=0.9,*/*;q=0.8"}
    if etag:
        headers["If-None-Match"] = etag
    request = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with opener.open(request, timeout=TIMEOUT) as response:
            raw = response.read(MAX_BYTES + 1)[:MAX_BYTES]
            body = raw.decode("utf-8", "replace")
            final = response.geturl()
            status = response.status
            response_etag = response.headers.get("ETag")
    except urllib.error.HTTPError as error:
        raw = error.read(MAX_BYTES + 1)[:MAX_BYTES]
        body = raw.decode("utf-8", "replace")
        final = error.geturl() or url
        status = error.code
        response_etag = error.headers.get("ETag") if error.headers else None
        message = error.msg if isinstance(getattr(error, "msg", ""), str) else ""
        if "not a public website" in message or "Only public https" in message:
            return {"httpStatus": None, "bodyText": "", "finalUrl": final, "redirect": "suspicious", "etag": None, "failure": "redirect_blocked", "timedOut": False, "networkError": False, "captcha": False, "method": "safe_http"}
    except (TimeoutError, socket.timeout):
        return {"httpStatus": None, "bodyText": "", "finalUrl": url, "redirect": "none", "etag": None, "failure": "timeout", "timedOut": True, "networkError": False, "captcha": False, "method": "safe_http"}
    except (urllib.error.URLError, ssl.SSLError, OSError):
        return {"httpStatus": None, "bodyText": "", "finalUrl": url, "redirect": "none", "etag": None, "failure": "network", "timedOut": False, "networkError": True, "captcha": False, "method": "safe_http"}
    start_host = urllib.parse.urlparse(url).hostname or ""
    end_host = urllib.parse.urlparse(final).hostname or ""
    redirect = "none"
    if end_host and start_host and end_host.lower() != start_host.lower():
        redirect = "same_site" if registrable(end_host) == registrable(start_host) else "suspicious"
    if redirect == "suspicious":
        body = ""
    return {
        "httpStatus": status,
        "bodyText": "" if status == 304 else body,
        "finalUrl": final,
        "redirect": redirect,
        "etag": response_etag,
        "failure": None,
        "timedOut": False,
        "networkError": False,
        "captcha": page_asks_for_captcha(body),
        "method": "safe_http",
    }


def claim_run(url: str, key: str) -> str | None:
    try:
        _status, payload = rest_json(url, key, "POST", "/rest/v1/opportunity_health_runs", {"status": "running"}, prefer="return=representation")
    except RuntimeError as error:
        if "23505" not in str(error) and "duplicate" not in str(error).lower():
            raise
        _status, running = rest_json(url, key, "GET", "/rest/v1/opportunity_health_runs?status=eq.running&select=id,started_at&limit=1")
        if not isinstance(running, list) or not running:
            return None
        started = running[0].get("started_at") or ""
        try:
            stamp = datetime.fromisoformat(started.replace("Z", "+00:00"))
        except ValueError:
            return None
        if datetime.now(timezone.utc) - stamp < timedelta(hours=2):
            print("overlap: a health run is already in progress")
            return None
        rest_json(url, key, "PATCH", f"/rest/v1/opportunity_health_runs?id=eq.{running[0]['id']}", {"status": "failed", "finished_at": datetime.now(timezone.utc).isoformat()})
        _status, payload = rest_json(url, key, "POST", "/rest/v1/opportunity_health_runs", {"status": "running"}, prefer="return=representation")
    if isinstance(payload, list) and payload:
        return str(payload[0]["id"])
    return None


def finish_run(url: str, key: str, run_id: str, count: int, status: str) -> None:
    rest_json(
        url,
        key,
        "PATCH",
        f"/rest/v1/opportunity_health_runs?id=eq.{run_id}",
        {"status": status, "finished_at": datetime.now(timezone.utc).isoformat(), "checked_count": count},
    )


def select_jobs(url: str, key: str, limit: int) -> list[dict]:
    columns = "id,title,company,apply_url,official_source_url,organization_id,availability_state,link_health,application_deadline,field_provenance,health_etag,discovered_at,verification_status"
    saved_status, saved = rest_json(
        url,
        key,
        "GET",
        "/rest/v1/applications?select=job_id&removed_at=is.null&job_id=not.is.null&order=last_updated.desc&limit=80",
    )
    del saved_status
    ids = []
    if isinstance(saved, list):
        for row in saved:
            job_id = row.get("job_id")
            if job_id and job_id not in ids:
                ids.append(job_id)
    jobs: list[dict] = []
    if ids:
        quoted = ",".join(ids[:limit])
        _status, payload = rest_json(url, key, "GET", f"/rest/v1/jobs?select={columns}&id=in.({quoted})")
        if isinstance(payload, list):
            jobs.extend(payload)
    if len(jobs) < limit:
        remaining = limit - len(jobs)
        cutoff = urllib.parse.quote((datetime.now(timezone.utc) - timedelta(hours=12)).isoformat())
        _status, extra = rest_json(
            url,
            key,
            "GET",
            f"/rest/v1/jobs?select={columns}&source_ats=neq.mail&is_stale=eq.false&or=(health_checked_at.is.null,health_checked_at.lt.{cutoff})&order=health_checked_at.asc.nullsfirst&limit={remaining}",
        )
        seen = {row["id"] for row in jobs}
        if isinstance(extra, list):
            jobs.extend(row for row in extra if row.get("id") not in seen)
    return jobs[:limit]


def tracked_users(url: str, key: str, job_id: str) -> list[str]:
    _status, payload = rest_json(url, key, "GET", f"/rest/v1/applications?select=user_id&job_id=eq.{job_id}&removed_at=is.null")
    if not isinstance(payload, list):
        return []
    return [row["user_id"] for row in payload if row.get("user_id")]


def followers(url: str, key: str, organization_id: str | None) -> list[str]:
    if not organization_id:
        return []
    _status, payload = rest_json(url, key, "GET", f"/rest/v1/organization_follows?select=user_id&organization_id=eq.{organization_id}")
    if not isinstance(payload, list):
        return []
    return [row["user_id"] for row in payload if row.get("user_id")]


def insert_notices(url: str, key: str, rows: list[dict]) -> None:
    if not rows:
        return
    rest_json(url, key, "POST", "/rest/v1/opportunity_notices?on_conflict=user_id,dedupe_key", rows, prefer="resolution=ignore-duplicates,return=minimal")


def check_job(job: dict, now_ms: int) -> dict:
    target = job.get("official_source_url") or job.get("apply_url") or ""
    provider_active, provider_method = provider_probe(target) if target else (None, None)
    fetched = fetch(target, job.get("health_etag")) if target else {
        "httpStatus": None, "bodyText": "", "finalUrl": None, "redirect": "none", "etag": None,
        "failure": "no_application_url", "timedOut": False, "networkError": False, "captcha": False, "method": "rejected",
    }
    if fetched.get("httpStatus") == 304:
        result = unchanged_health(job.get("availability_state"))
    else:
        result = classify_health({
            "httpStatus": fetched.get("httpStatus"),
            "timedOut": fetched.get("timedOut"),
            "networkError": fetched.get("networkError"),
            "captcha": fetched.get("captcha"),
            "redirect": fetched.get("redirect"),
            "bodyText": fetched.get("bodyText"),
            "providerActive": provider_active,
            "deadline": job.get("application_deadline"),
            "now": now_ms,
            "previousAvailability": job.get("availability_state"),
        })
    method = provider_method or fetched.get("method") or "safe_http"
    if provider_method and fetched.get("method") == "safe_http":
        method = "provider_api+safe_http"
    return {"result": result, "fetched": fetched, "method": method}


def store_job(url: str, key: str, job: dict, checked: dict, now_iso: str) -> None:
    result = checked["result"]
    provenance = job.get("field_provenance")
    deadline_conflict = provenance.get("deadline_conflict") if isinstance(provenance, dict) else None
    if deadline_conflict and result["availability"] == "expired":
        result = {
            **result,
            "availability": "requires_manual",
            "hideFromActiveFeed": False,
            "confidence": "low",
            "evidence": "The stored record already notes a conflict between an open-application sentence and a past deadline. This check does not resolve it.",
        }
        checked = {**checked, "result": result}
    fetched = checked["fetched"]
    patch = {
        "availability_state": result["availability"],
        "link_health": result["linkHealth"],
        "health_checked_at": now_iso,
        "health_method": checked["method"],
        "health_confidence": result["confidence"],
        "health_evidence": result["evidence"],
        "health_failure": result["failure"],
        "health_http_status": fetched.get("httpStatus"),
        "health_final_url": fetched.get("finalUrl"),
    }
    if fetched.get("etag"):
        patch["health_etag"] = fetched["etag"]
    if result["availability"] in {"open", "closing_soon"} and result["confidence"] != "low":
        patch["last_verified_at"] = now_iso
    if result["hideFromActiveFeed"] and result["availability"] == "closed":
        patch["listing_status"] = "closed"
        patch["is_stale"] = True
    elif result["hideFromActiveFeed"] and result["availability"] == "expired":
        patch["listing_status"] = "expired"
        patch["is_stale"] = True
    elif result["hideFromActiveFeed"] and result["availability"] == "paused":
        patch["is_stale"] = True
    rest_json(url, key, "PATCH", f"/rest/v1/jobs?id=eq.{job['id']}", patch, prefer="return=minimal")
    rest_json(url, key, "POST", "/rest/v1/opportunity_health_checks", {
        "job_id": job["id"],
        "method": checked["method"],
        "http_status": fetched.get("httpStatus"),
        "source_url": job.get("official_source_url") or job.get("apply_url"),
        "final_url": fetched.get("finalUrl"),
        "availability_state": result["availability"],
        "link_health": result["linkHealth"],
        "confidence": result["confidence"],
        "evidence": result["evidence"],
        "failure_reason": result["failure"],
        "previous_availability": job.get("availability_state"),
        "new_availability": result["availability"],
        "etag": fetched.get("etag"),
    }, prefer="return=minimal")


def notices_for(job: dict, checked: dict) -> list[tuple[str, str, str]]:
    result = checked["result"]
    fetched = checked["fetched"]
    previous = job.get("availability_state")
    events = []
    if result["availability"] == "closed" and previous != "closed":
        events.append(("listing_closed", f"{job['id']}:listing_closed", f"{job.get('title') or 'This role'} is marked closed."))
    if result["availability"] == "expired" and previous != "expired":
        events.append(("deadline_passed", f"{job['id']}:deadline_passed", f"The deadline for {job.get('title') or 'this role'} has passed."))
    if result["linkHealth"] in {"broken", "suspicious_redirect"} and job.get("link_health") != result["linkHealth"]:
        events.append(("link_broken", f"{job['id']}:link_broken:{result['linkHealth']}", f"The application link for {job.get('title') or 'this role'} needs attention."))
    final_url = fetched.get("finalUrl") or ""
    source = job.get("apply_url") or ""
    if final_url and source and urllib.parse.urlparse(final_url).path.rstrip("/") != urllib.parse.urlparse(source).path.rstrip("/") and result["linkHealth"] == "redirected":
        events.append(("link_changed", f"{job['id']}:link_changed:{final_url[:180]}", f"The application link for {job.get('title') or 'this role'} resolved to a different page."))
    return events


def discovered_recently(value: str | None) -> bool:
    if not value:
        return False
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return datetime.now(timezone.utc) - stamp <= timedelta(days=7)


def main() -> int:
    parser = argparse.ArgumentParser(description="Check stored opportunity links.")
    parser.add_argument("--limit", type=int, default=20)
    args = parser.parse_args()
    limit = max(1, min(args.limit, 40))
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    url, key = credentials()
    run_id = claim_run(url, key)
    if not run_id:
        return 0
    counts = {"checked": 0}
    try:
        jobs = select_jobs(url, key, limit)
        now = datetime.now(timezone.utc)
        now_ms = int(now.timestamp() * 1000)
        now_iso = now.isoformat()
        for index, job in enumerate(jobs):
            if index:
                time.sleep(0.4)
            checked = check_job(job, now_ms)
            store_job(url, key, job, checked, now_iso)
            counts["checked"] += 1
            availability = checked["result"]["availability"]
            link = checked["result"]["linkHealth"]
            counts[availability] = counts.get(availability, 0) + 1
            counts[link] = counts.get(link, 0) + 1
            notice_rows = []
            for user_id in tracked_users(url, key, job["id"]):
                for kind, dedupe, summary in notices_for(job, checked):
                    notice_rows.append({"user_id": user_id, "job_id": job["id"], "kind": kind, "dedupe_key": dedupe, "summary": summary})
            if (
                checked["result"]["availability"] == "open"
                and checked["result"]["confidence"] == "high"
                and job.get("verification_status") == "verified_source"
                and discovered_recently(job.get("discovered_at"))
            ):
                for user_id in followers(url, key, job.get("organization_id")):
                    notice_rows.append({
                        "user_id": user_id,
                        "job_id": job["id"],
                        "kind": "followed_company_hiring",
                        "dedupe_key": f"{job['id']}:followed_company_hiring",
                        "summary": f"{job.get('company') or 'A followed organization'} has a newly stored opening: {job.get('title') or 'role'}.",
                    })
            insert_notices(url, key, notice_rows)
            print(f"checked {job.get('company') or ''} | {availability} | {link} | {checked['result']['confidence']}")
        finish_run(url, key, run_id, counts["checked"], "finished")
    except Exception:
        finish_run(url, key, run_id, counts["checked"], "failed")
        raise
    print("summary " + json.dumps(counts, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
