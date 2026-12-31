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
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from ingest.batch_verify import (
    checked_from_index,
    decide_job,
    duplicate_external_ids,
    group_boards,
    health_patch,
    load_board,
    load_checkpoint,
    parse_external_id,
    provider_fetch,
    resume_scan_cursor,
    save_checkpoint,
    spread_sample,
    verification_quotas,
)
from ingest.health import classify_health, page_asks_for_captcha, provider_target, unchanged_health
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


def _listed_id(payload: object, posting_id: str | None) -> bool | None:
    if not isinstance(payload, dict) or not posting_id:
        return None
    identity = str(payload.get("id") or payload.get("uuid") or "")
    if identity == posting_id:
        return True
    return None


def provider_probe(job: dict) -> tuple[bool | None, str | None]:
    target, posting_id = provider_target(job.get("apply_url") or "", job.get("official_source_url") or "", job.get("external_id") or "")
    if not target:
        return None, None
    fetched = fetch(target, None)
    if fetched.get("timedOut") or fetched.get("networkError") or fetched.get("httpStatus") is None:
        return None, None
    if fetched.get("redirect") == "suspicious" or fetched.get("truncated"):
        return None, None
    host = (urllib.parse.urlparse(target).hostname or "").lower()
    if host.endswith("ashbyhq.com"):
        if fetched.get("httpStatus") != 200:
            return None, None
        try:
            payload = json.loads(fetched.get("bodyText") or "")
        except json.JSONDecodeError:
            return None, None
        jobs = payload.get("jobs") if isinstance(payload, dict) else None
        if not isinstance(jobs, list) or not posting_id:
            return None, None
        for item in jobs:
            if not isinstance(item, dict):
                continue
            identity = " ".join(str(item.get(key) or "") for key in ("id", "jobUrl", "applyUrl"))
            if posting_id in identity:
                return True, "provider_api"
        return False, "provider_api"
    if fetched.get("httpStatus") == 404:
        return False, "provider_api"
    if fetched.get("httpStatus") != 200:
        return None, None
    try:
        payload = json.loads(fetched.get("bodyText") or "")
    except json.JSONDecodeError:
        return None, None
    listed = _listed_id(payload, posting_id)
    if listed is True:
        return True, "provider_api"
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
            raw = response.read(MAX_BYTES + 1)
            truncated = len(raw) > MAX_BYTES
            raw = raw[:MAX_BYTES]
            body = raw.decode("utf-8", "replace")
            final = response.geturl()
            status = response.status
            response_etag = response.headers.get("ETag")
    except urllib.error.HTTPError as error:
        raw = error.read(MAX_BYTES + 1)
        truncated = len(raw) > MAX_BYTES
        raw = raw[:MAX_BYTES]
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
        "truncated": truncated,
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


def normalize_country(country: str) -> str:
    cleaned = " ".join(country.split())
    if not cleaned:
        return ""
    allowed = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .'-")
    if (
        len(cleaned) < 2
        or len(cleaned) > 40
        or cleaned[0] not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
        or any(char not in allowed for char in cleaned)
    ):
        raise ValueError("invalid country")
    return cleaned


def country_clause(country: str) -> str:
    cleaned = normalize_country(country)
    if not cleaned:
        return ""
    return "&country=eq." + urllib.parse.quote(cleaned)


def select_jobs(url: str, key: str, limit: int, spread: bool = False, country: str = "") -> list[dict]:
    clause = country_clause(country)
    columns = "id,title,company,apply_url,official_source_url,external_id,organization_id,availability_state,link_health,application_deadline,field_provenance,health_etag,discovered_at,verification_status,source_ats,country"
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
        _status, payload = rest_json(url, key, "GET", f"/rest/v1/jobs?select={columns}&id=in.({quoted}){clause}")
        if isinstance(payload, list):
            jobs.extend(payload)
    seen = {row["id"] for row in jobs}
    cutoff = urllib.parse.quote((datetime.now(timezone.utc) - timedelta(hours=12)).isoformat())
    if spread and len(jobs) < limit:
        per = max(1, limit // 5)
        for provider in ("greenhouse", "lever", "ashby", "smartrecruiters", "workable", "official_page"):
            _status, extra = rest_json(
                url,
                key,
                "GET",
                f"/rest/v1/jobs?select={columns}&source_ats=eq.{provider}&is_stale=eq.false&or=(health_checked_at.is.null,health_checked_at.lt.{cutoff})&order=posted_at.desc&limit={per}{clause}",
            )
            if isinstance(extra, list):
                for row in extra:
                    if row.get("id") not in seen:
                        jobs.append(row)
                        seen.add(row["id"])
            if len(jobs) >= limit:
                break
    if len(jobs) < limit:
        now = datetime.now(timezone.utc)
        deadline_start = urllib.parse.quote(now.isoformat())
        deadline_end = urllib.parse.quote((now + timedelta(days=14)).isoformat())
        deadline_limit = min(200, limit - len(jobs))
        _status, due = rest_json(
            url,
            key,
            "GET",
            f"/rest/v1/jobs?select={columns}&source_ats=neq.mail&is_stale=eq.false"
            f"&application_deadline=gte.{deadline_start}&application_deadline=lte.{deadline_end}"
            f"&or=(health_checked_at.is.null,health_checked_at.lt.{cutoff})"
            f"&order=application_deadline.asc&limit={deadline_limit}{clause}",
        )
        if isinstance(due, list):
            for row in due:
                if row.get("id") in seen:
                    continue
                jobs.append(row)
                seen.add(row["id"])
                if len(jobs) >= limit:
                    break
    if len(jobs) < limit:
        remaining = limit - len(jobs)
        fetch_limit = min(1000, remaining + 40)
        _status, extra = rest_json(
            url,
            key,
            "GET",
            f"/rest/v1/jobs?select={columns}&source_ats=neq.mail&is_stale=eq.false&or=(health_checked_at.is.null,health_checked_at.lt.{cutoff})&order=health_checked_at.asc.nullsfirst&limit={fetch_limit}{clause}",
        )
        if isinstance(extra, list):
            for row in extra:
                if row.get("id") in seen:
                    continue
                jobs.append(row)
                seen.add(row["id"])
                if len(jobs) >= limit:
                    break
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
    page_url = job.get("official_source_url") or job.get("apply_url") or ""
    apply_url = job.get("apply_url") or page_url
    provider_active, provider_method = provider_probe(job)
    fetched = fetch(page_url, job.get("health_etag")) if page_url else {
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
    result, patch = health_patch(job, checked, now_iso)
    checked = {**checked, "result": result}
    fetched = checked["fetched"]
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


JOB_COLUMNS = "id,title,company,apply_url,official_source_url,external_id,organization_id,availability_state,link_health,application_deadline,field_provenance,health_etag,discovered_at,verification_status,source_ats"
BOARD_FILTER = "source_ats=in.(greenhouse,lever,ashby,smartrecruiters)"
DEFER_MINUTES = 20


def notice_maps(url: str, key: str) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
    """One read of saved applications and follows. Job patches never include application status."""
    saved: dict[str, list[str]] = {}
    follows: dict[str, list[str]] = {}
    _status, applications = rest_json(
        url,
        key,
        "GET",
        "/rest/v1/applications?select=job_id,user_id&removed_at=is.null&job_id=not.is.null&limit=500",
    )
    if isinstance(applications, list):
        for row in applications:
            job_id = row.get("job_id")
            user_id = row.get("user_id")
            if job_id and user_id:
                saved.setdefault(job_id, []).append(user_id)
    _status, rows = rest_json(url, key, "GET", "/rest/v1/organization_follows?select=organization_id,user_id&limit=500")
    if isinstance(rows, list):
        for row in rows:
            organization_id = row.get("organization_id")
            user_id = row.get("user_id")
            if organization_id and user_id:
                follows.setdefault(organization_id, []).append(user_id)
    return saved, follows


def record_job(url: str, key: str, job: dict, checked: dict, now_iso: str, saved: dict[str, list[str]], follows: dict[str, list[str]], dry_run: bool) -> None:
    if not dry_run:
        store_job(url, key, job, checked, now_iso)
    notice_rows = []
    for user_id in saved.get(job["id"], []):
        for kind, dedupe, summary in notices_for(job, checked):
            notice_rows.append({"user_id": user_id, "job_id": job["id"], "kind": kind, "dedupe_key": dedupe, "summary": summary})
    if (
        checked["result"]["availability"] == "open"
        and checked["result"]["confidence"] == "high"
        and job.get("verification_status") == "verified_source"
        and discovered_recently(job.get("discovered_at"))
    ):
        for user_id in follows.get(job.get("organization_id"), []):
            notice_rows.append({
                "user_id": user_id,
                "job_id": job["id"],
                "kind": "followed_company_hiring",
                "dedupe_key": f"{job['id']}:followed_company_hiring",
                "summary": f"{job.get('company') or 'A followed organization'} has a newly stored opening: {job.get('title') or 'role'}.",
            })
    if notice_rows and not dry_run:
        insert_notices(url, key, notice_rows)


def discovered_since(hours: int) -> str:
    if hours <= 0:
        return ""
    stamp = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
    return f"&discovered_at=gte.{urllib.parse.quote(stamp, safe='')}"


FRESHNESS_TIERS = ("india_remote", "india", "research", "expired", "unchecked")


def bookmark_filter(job_ids: list[str], cutoff: str) -> str:
    quoted_cutoff = urllib.parse.quote(cutoff, safe="")
    due = f"or=(health_checked_at.is.null,health_checked_at.lt.{quoted_cutoff})"
    listing = "listing_status=not.in.(closed,expired,removed)"
    if not job_ids:
        return "id=eq.00000000-0000-0000-0000-000000000000"
    quoted = ",".join(job_ids[:80])
    return f"id=in.({quoted})&{listing}&{due}"


def balanced_filter(tier: str, now: datetime, job_ids: list[str] | None = None) -> str:
    """Select rows that need a new check. An old health timestamp is not a closure."""
    age7 = urllib.parse.quote((now - timedelta(days=7)).isoformat(), safe="")
    age5 = urllib.parse.quote((now - timedelta(days=5)).isoformat(), safe="")
    age1 = urllib.parse.quote((now - timedelta(days=1)).isoformat(), safe="")
    start = urllib.parse.quote(now.isoformat(), safe="")
    soon = urllib.parse.quote((now + timedelta(days=21)).isoformat(), safe="")
    open_verified = (
        "verification_status=eq.verified_source&availability_state=in.(open,closing_soon)"
        "&listing_status=not.in.(closed,expired,removed)"
    )
    if tier == "approaching":
        return open_verified + f"&health_checked_at=gte.{age7}&health_checked_at=lt.{age5}"
    if tier == "stale":
        return open_verified + f"&health_checked_at=lt.{age7}"
    if tier == "india":
        return open_verified + f"&country=eq.India&or=(health_checked_at.is.null,health_checked_at.lt.{age5})"
    if tier == "india_remote":
        return open_verified + f"&remote_eligibility=eq.india&or=(health_checked_at.is.null,health_checked_at.lt.{age5})"
    if tier == "research":
        return (
            "opportunity_type=eq.research_internship&listing_status=not.in.(closed,expired,removed)"
            f"&application_deadline=gte.{start}&application_deadline=lte.{soon}"
            f"&or=(health_checked_at.is.null,health_checked_at.lt.{age1})"
        )
    if tier == "bookmarked":
        return bookmark_filter(job_ids or [], (now - timedelta(days=5)).isoformat())
    return "health_checked_at=is.null&listing_status=not.in.(closed,expired,removed)&source_ats=neq.mail"


def freshness_filter(tier: str, cutoff: str) -> str:
    """Expired verification is not an expired job. Timeouts never select a closure."""
    quoted = urllib.parse.quote(cutoff, safe="")
    verified = (
        f"verification_status=eq.verified_source&availability_state=in.(open,closing_soon)"
        f"&listing_status=not.in.(closed,expired,removed)&health_checked_at=lt.{quoted}"
    )
    if tier == "india_remote":
        return verified + "&country=eq.India&remote_eligibility=eq.india"
    if tier == "india":
        return verified + "&country=eq.India"
    if tier == "research":
        return verified + "&opportunity_type=in.(research_internship,research_assistantship,fellowship,visiting_program)"
    if tier == "expired":
        return verified
    return "health_checked_at=is.null"


def unchecked_page(url: str, key: str, cursor: str | None, page_size: int, since: str = "", job_filter: str = "health_checked_at=is.null") -> list[dict]:
    path = f"/rest/v1/jobs?select={JOB_COLUMNS}&{job_filter}&{BOARD_FILTER}&order=id.asc&limit={page_size}{since}"
    if cursor:
        path += f"&id=gt.{urllib.parse.quote(cursor, safe='')}"
    _status, payload = rest_json(url, key, "GET", path)
    return payload if isinstance(payload, list) else []


def board_jobs(url: str, key: str, provider: str, token: str, limit: int, since: str = "", job_filter: str = "health_checked_at=is.null") -> list[dict]:
    rows: list[dict] = []
    cursor = None
    pattern = urllib.parse.quote(f"{provider}:{token}:*", safe="*")
    while len(rows) < limit:
        size = min(1000, limit - len(rows))
        path = f"/rest/v1/jobs?select={JOB_COLUMNS}&{job_filter}&external_id=like.{pattern}&order=id.asc&limit={size}{since}"
        if cursor:
            path += f"&id=gt.{urllib.parse.quote(cursor, safe='')}"
        _status, payload = rest_json(url, key, "GET", path)
        if not isinstance(payload, list) or not payload:
            break
        rows.extend(payload)
        cursor = str(payload[-1]["id"])
        if len(payload) < size:
            break
    return rows[:limit]


def run_per_job(url: str, key: str, limit: int, spread: bool, country: str = "", dry_run: bool = False) -> dict:
    counts = {"checked": 0}
    jobs = select_jobs(url, key, limit, spread=spread, country=country)
    now = datetime.now(timezone.utc)
    now_ms = int(now.timestamp() * 1000)
    now_iso = now.isoformat()
    saved, follows = ({}, {}) if dry_run else notice_maps(url, key)
    for index, job in enumerate(jobs):
        if index and not dry_run:
            time.sleep(0.4)
        checked = check_job(job, now_ms)
        record_job(url, key, job, checked, now_iso, saved, follows, dry_run)
        counts["checked"] += 1
        availability = checked["result"]["availability"]
        counts[availability] = counts.get(availability, 0) + 1
        counts[checked["result"]["linkHealth"]] = counts.get(checked["result"]["linkHealth"], 0) + 1
        print(f"checked {job.get('source_ats') or ''} | {job.get('company') or ''} | {availability} | {checked['result']['linkHealth']} | {checked['result']['confidence']}")
    return counts


def run_batch(url: str, key: str, limit: int, dry_run: bool, checkpoint_path: Path, workers: int, since: str = "", job_filter: str = "health_checked_at=is.null", tier: str | None = None) -> dict:
    checkpoint = load_checkpoint(checkpoint_path)
    now = datetime.now(timezone.utc)
    cursor = resume_scan_cursor(checkpoint, now) if checkpoint.get("tier") == tier else None
    deferred = dict(checkpoint.get("deferred") or {})
    counts = {"checked": 0, "skipped": 0, "boards": 0, "open": 0, "requires_manual": 0}
    saved, follows = ({}, {}) if dry_run else notice_maps(url, key)
    seen_boards: set[tuple[str, str]] = set()
    wraps = 0
    while counts["checked"] < limit and wraps < 2:
        probe = unchecked_page(url, key, cursor, 400, since, job_filter)
        if not probe:
            cursor = None
            wraps += 1
            checkpoint = {"cursor": None, "deferred": deferred, "tier": tier}
            save_checkpoint(checkpoint_path, checkpoint)
            continue
        pending: list[tuple[str, str]] = []
        queued: set[tuple[str, str]] = set()
        for job in probe:
            if counts["checked"] >= limit:
                break
            parsed = parse_external_id(job.get("external_id") or "")
            if not parsed:
                checked = decide_job(job, None, int(now.timestamp() * 1000))
                if checked:
                    record_job(url, key, job, checked, now.isoformat(), saved, follows, dry_run)
                    counts["checked"] += 1
                    counts["requires_manual"] += 1
                continue
            board = (parsed[0], parsed[1])
            if board in seen_boards or board in queued:
                continue
            retry_at = deferred.get(f"{board[0]}:{board[1]}")
            if isinstance(retry_at, str):
                try:
                    if datetime.fromisoformat(retry_at.replace("Z", "+00:00")) > datetime.now(timezone.utc):
                        continue
                except ValueError:
                    pass
            pending.append(board)
            queued.add(board)
        if pending:
            step = max(1, workers)
            for offset in range(0, len(pending), step):
                if counts["checked"] >= limit:
                    break
                chunk = pending[offset : offset + step]
                with ThreadPoolExecutor(max_workers=step) as pool:
                    loaded = list(pool.map(lambda item: (item, load_board(item[0], item[1], provider_fetch)), chunk))
                for (provider, token), index in loaded:
                    if counts["checked"] >= limit:
                        break
                    seen_boards.add((provider, token))
                    counts["boards"] += 1
                    board_key = f"{provider}:{token}"
                    if index.error != "not_modified" and not index.complete and not index.listings:
                        deferred[board_key] = (datetime.now(timezone.utc) + timedelta(minutes=DEFER_MINUTES)).isoformat()
                        print(f"board {provider} {token} | incomplete | deferred")
                        continue
                    deferred.pop(board_key, None)
                    remaining = limit - counts["checked"]
                    targets = board_jobs(url, key, provider, token, remaining, since, job_filter)
                    duplicates = duplicate_external_ids(targets)
                    opened = 0
                    review = 0
                    skipped = 0
                    now = datetime.now(timezone.utc)
                    now_ms = int(now.timestamp() * 1000)
                    now_iso = now.isoformat()
                    for job in targets:
                        if counts["checked"] >= limit:
                            break
                        checked = checked_from_index(job, index, now_ms)
                        if checked is None:
                            skipped += 1
                            counts["skipped"] += 1
                            continue
                        if job.get("external_id") in duplicates:
                            checked = {
                                **checked,
                                "result": {
                                    **checked["result"],
                                    "evidence": checked["result"]["evidence"] + " Duplicate stored requisition id; application rows were not changed.",
                                },
                            }
                        record_job(url, key, job, checked, now_iso, saved, follows, dry_run)
                        counts["checked"] += 1
                        availability = checked["result"]["availability"]
                        counts[availability] = counts.get(availability, 0) + 1
                        if availability == "open":
                            opened += 1
                        elif availability == "requires_manual":
                            review += 1
                    print(
                        f"board {provider} {token} | listed={len(index.listings)} | complete={str(index.complete).lower()} | "
                        f"open={opened} | review={review} | skipped={skipped}"
                    )
        cursor = str(probe[-1]["id"])
        checkpoint = {"cursor": cursor, "deferred": deferred, "tier": tier}
        save_checkpoint(checkpoint_path, checkpoint)
        if not pending and len(probe) < 400:
            cursor = None
            wraps += 1
    return counts


def run_freshness(url: str, key: str, limit: int, dry_run: bool, checkpoint_path: Path, workers: int) -> dict:
    """Recheck expired verifications before untouched rows. A provider error does not close a job."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    checkpoint = load_checkpoint(checkpoint_path)
    start = checkpoint.get("tier") if checkpoint.get("tier") in FRESHNESS_TIERS else FRESHNESS_TIERS[0]
    totals = {"checked": 0, "skipped": 0, "boards": 0, "open": 0, "requires_manual": 0}
    started = False
    for tier in FRESHNESS_TIERS:
        if not started:
            if tier != start:
                continue
            started = True
        if totals["checked"] >= limit:
            break
        print(f"tier {tier}")
        counts = run_batch(
            url,
            key,
            limit - totals["checked"],
            dry_run,
            checkpoint_path,
            workers,
            "",
            freshness_filter(tier, cutoff),
            tier,
        )
        for name, value in counts.items():
            totals[name] = totals.get(name, 0) + value
        if totals["checked"] >= limit:
            break
        save_checkpoint(checkpoint_path, {"cursor": None, "deferred": {}, "tier": None})
    totals["priority"] = "freshness"
    return totals


def saved_job_ids(url: str, key: str) -> list[str]:
    _status, payload = rest_json(
        url,
        key,
        "GET",
        "/rest/v1/applications?select=job_id&removed_at=is.null&job_id=not.is.null&order=last_updated.desc&limit=80",
    )
    if not isinstance(payload, list):
        return []
    ids: list[str] = []
    for row in payload:
        job_id = row.get("job_id")
        if job_id and job_id not in ids:
            ids.append(str(job_id))
    return ids


def run_balanced(url: str, key: str, limit: int, dry_run: bool, checkpoint_path: Path, workers: int) -> dict:
    """Spend the limit by reserved shares so one category cannot consume the run."""
    now = datetime.now(timezone.utc)
    quotas = verification_quotas(limit)
    remote_quota = quotas["india"] // 2
    country_quota = quotas["india"] - remote_quota
    bookmarks = saved_job_ids(url, key)
    plan = [
        ("approaching", quotas["approaching"], balanced_filter("approaching", now)),
        ("stale", quotas["stale"], balanced_filter("stale", now)),
        ("india", country_quota, balanced_filter("india", now)),
        ("india_remote", remote_quota, balanced_filter("india_remote", now)),
        ("research", quotas["research"], balanced_filter("research", now)),
        ("bookmarked", quotas["bookmarked"], balanced_filter("bookmarked", now, bookmarks)),
        ("unchecked", quotas["unchecked"], balanced_filter("unchecked", now)),
    ]
    totals = {"checked": 0, "skipped": 0, "boards": 0, "open": 0, "requires_manual": 0, "quotas": quotas}
    filled: dict[str, int] = {}
    for tier, quota, job_filter in plan:
        if quota <= 0 or totals["checked"] >= limit:
            continue
        print(f"tier {tier} quota={quota}")
        counts = run_batch(
            url,
            key,
            min(quota, limit - totals["checked"]),
            dry_run,
            checkpoint_path,
            workers,
            "",
            job_filter,
            tier,
        )
        filled[tier] = counts.get("checked", 0)
        for name, value in counts.items():
            if name == "checked":
                totals["checked"] += value
            elif isinstance(value, int):
                totals[name] = totals.get(name, 0) + value
    unused = limit - totals["checked"]
    for tier, quota, job_filter in plan:
        if unused <= 0:
            break
        if filled.get(tier, 0) < quota:
            continue
        print(f"tier {tier} spill={unused}")
        counts = run_batch(url, key, unused, dry_run, checkpoint_path, workers, "", job_filter, tier)
        filled[tier] = filled.get(tier, 0) + counts.get("checked", 0)
        unused -= counts.get("checked", 0)
        for name, value in counts.items():
            if name == "checked":
                totals["checked"] += value
            elif isinstance(value, int):
                totals[name] = totals.get(name, 0) + value
    totals["priority"] = "balanced"
    return totals


SAMPLE_PROVIDERS = ("greenhouse", "lever", "ashby", "smartrecruiters", "workable", "official_page")


def sample_bucket(availability: str | None, failed: bool) -> str:
    if failed or availability is None:
        return "provider_failure"
    if availability in {"open", "closing_soon"}:
        return "still_open"
    if availability == "closed":
        return "closed"
    if availability == "expired":
        return "expired"
    return "requires_manual"


def run_stale_sample(url: str, key: str, limit: int, workers: int) -> dict:
    """Read a spread of stale verified rows and provider listings. This does not patch jobs."""
    started = time.perf_counter()
    now = datetime.now(timezone.utc)
    cutoff = urllib.parse.quote((now - timedelta(days=7)).isoformat(), safe="")
    columns = "id,external_id,apply_url,official_source_url,source_ats,country,availability_state,application_deadline,title,company,health_etag,field_provenance"
    per = max(1, min(200, limit))
    rows: list[dict] = []
    for provider in SAMPLE_PROVIDERS:
        path = (
            f"/rest/v1/jobs?select={columns}&source_ats=eq.{urllib.parse.quote(provider, safe='')}"
            "&verification_status=eq.verified_source&availability_state=in.(open,closing_soon)"
            "&listing_status=not.in.(closed,expired,removed)"
            f"&health_checked_at=lt.{cutoff}&order=health_checked_at.asc&limit={per}"
        )
        _status, payload = rest_json(url, key, "GET", path)
        if isinstance(payload, list):
            rows.extend(payload)
    chosen = spread_sample(rows, limit)
    counts = {
        "priority": "sample",
        "selected": len(chosen),
        "checked": 0,
        "still_open": 0,
        "closed": 0,
        "expired": 0,
        "requires_manual": 0,
        "provider_failure": 0,
        "boards": 0,
        "writes": 0,
    }
    groups, unmapped = group_boards(chosen)
    now_ms = int(now.timestamp() * 1000)
    step = max(1, min(workers, 4))
    boards = list(groups.items())
    for offset in range(0, len(boards), step):
        chunk = boards[offset : offset + step]
        with ThreadPoolExecutor(max_workers=step) as pool:
            loaded = list(pool.map(lambda item: (item[0], load_board(item[0][0], item[0][1], provider_fetch)), chunk))
        for (provider, token), index in loaded:
            counts["boards"] += 1
            targets = groups[(provider, token)]
            failed_board = index.error != "not_modified" and not index.complete and not index.listings
            for job in targets:
                if counts["checked"] >= limit:
                    break
                if failed_board:
                    bucket = "provider_failure"
                else:
                    checked = checked_from_index(job, index, now_ms)
                    availability = None if checked is None else checked["result"]["availability"]
                    bucket = sample_bucket(availability, checked is None)
                counts[bucket] += 1
                counts["checked"] += 1
    for job in unmapped:
        if counts["checked"] >= limit:
            break
        checked = check_job(job, now_ms)
        failure = checked["result"].get("failure")
        failed = failure in {"timeout", "network"} or checked["fetched"].get("timedOut") or checked["fetched"].get("networkError")
        bucket = "provider_failure" if failed else sample_bucket(checked["result"]["availability"], False)
        counts[bucket] += 1
        counts["checked"] += 1
    counts["elapsed_seconds"] = round(time.perf_counter() - started, 1)
    return counts


def main(argv: list[str] | None = None) -> int:
    mode = os.environ.get("GROW_TRACK_PIPELINE_MODE", "").strip().lower()
    if mode == "plan":
        print(json.dumps({"status": "planned", "writes": 0, "executed": False}))
        return 0
    parser = argparse.ArgumentParser(description="Check stored opportunities against official provider listings.")
    parser.add_argument("--limit", type=int, default=100, help="Maximum opportunities to persist this run (1-5000).")
    parser.add_argument("--spread", action="store_true", help="Legacy per-job sample across providers.")
    parser.add_argument("--per-job", action="store_true", help="Fetch each opportunity separately instead of one board listing.")
    parser.add_argument("--dry-run", action="store_true", help="Read provider listings and print decisions without writing.")
    parser.add_argument("--workers", type=int, default=3, help="Concurrent board fetches.")
    parser.add_argument("--newer-than-hours", type=int, default=0, help="Only rows discovered within this many hours.")
    parser.add_argument("--country", default="", help="Stored country for a per-job check, for example India.")
    parser.add_argument("--priority", choices=["unchecked", "freshness", "balanced", "sample"], default="balanced", help="balanced reserves a share for each freshness category.")
    args = parser.parse_args(argv)
    if mode == "dry-run":
        args.dry_run = True
    try:
        country = normalize_country(args.country)
    except ValueError:
        print("invalid country")
        return 2
    limit = max(1, min(args.limit, 5000))
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    url, key = credentials()
    checkpoint_path = Path(__file__).resolve().parent / ".verify-checkpoint.json"
    since = discovered_since(max(0, args.newer_than_hours))
    per_job = bool(args.per_job or args.spread or country)
    spread = bool(args.per_job or args.spread)
    if args.dry_run:
        if per_job:
            counts = run_per_job(url, key, limit, spread, country, dry_run=True)
        elif args.priority == "sample":
            counts = run_stale_sample(url, key, limit, max(1, min(args.workers, 4)))
        elif args.priority == "freshness":
            checkpoint_path = Path(tempfile.gettempdir()) / "grow-verify-dry-run.json"
            counts = run_freshness(url, key, limit, True, checkpoint_path, max(1, min(args.workers, 4)))
        elif args.priority == "balanced":
            checkpoint_path = Path(tempfile.gettempdir()) / "grow-verify-dry-run.json"
            counts = run_balanced(url, key, limit, True, checkpoint_path, max(1, min(args.workers, 4)))
        else:
            checkpoint_path = Path(tempfile.gettempdir()) / "grow-verify-dry-run.json"
            counts = run_batch(url, key, limit, True, checkpoint_path, max(1, min(args.workers, 4)), since)
        print("summary " + json.dumps(counts, sort_keys=True))
        return 0
    if args.priority == "sample":
        print("sample is read-only; pass --dry-run")
        return 2
    run_id = claim_run(url, key)
    if not run_id:
        return 0
    counts = {"checked": 0}
    try:
        if per_job:
            counts = run_per_job(url, key, limit, spread, country, dry_run=False)
        elif args.priority == "freshness":
            counts = run_freshness(url, key, limit, False, checkpoint_path, max(1, min(args.workers, 4)))
        elif args.priority == "balanced":
            counts = run_balanced(url, key, limit, False, checkpoint_path, max(1, min(args.workers, 4)))
        else:
            counts = run_batch(url, key, limit, False, checkpoint_path, max(1, min(args.workers, 4)), since)
        finish_run(url, key, run_id, counts["checked"], "finished")
    except KeyboardInterrupt:
        finish_run(url, key, run_id, counts.get("checked", 0), "failed")
        print("interrupted; checkpoint saved")
        return 1
    except Exception:
        finish_run(url, key, run_id, counts.get("checked", 0), "failed")
        raise
    print("summary " + json.dumps(counts, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
