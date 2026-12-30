#!/usr/bin/env python3
"""Upsert permitted public Greenhouse, Lever, Ashby, and SmartRecruiters boards.

Uses the Python standard library. Reads enabled rows from public.sources.
If that table cannot be read, it stops rather than bypassing the registry.
A failed board does not disable the source, delete listings, or mark them closed.
A listing missing from a complete board read is marked removed and left in place.
GitHub Actions cron times are not guaranteed.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

from ingest.normalize import classify_location, infer_experience, infer_role, infer_type, plain_text
from ingest.pacing import HostPacer, checkpoint_done, fetch_concurrency, run_bounded, source_host
from ingest.programs import extract_program, program_by_key
from ingest.providers import ADAPTERS, TIMEOUT, announcement_rows, list_url
from ingest.registry import (
    NotModified,
    dedupe_rows,
    http_get,
    missing_listing_ids,
    next_health,
    overlap_active,
    parse_source_rows,
    rest_json,
    source_due,
    slug_ok,
    source_group,
)
from ingest.source_policy import aggregator_block, removal_blocked

USER_AGENT = "GrowTrack/1.0 (+local ingest)"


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


def load_sources(url: str, key: str) -> tuple[list[dict], bool]:
    path = (
        "/rest/v1/sources?select=id,name,provider,external_key,source_type,source_url,categories,organization_id,"
        "enabled,terms_review_status,consecutive_failures,discovered_count,rate_limit_per_minute,"
        "last_successful_at,polling_interval_hours,"
        "organizations(name,organization_type)&enabled=eq.true&terms_review_status=eq.permitted"
    )
    # PostgREST commonly caps a response at 1,000 rows. Stable keyset paging
    # prevents the first 1,000 organizations from permanently hiding the rest.
    rows: list[dict] = []
    cursor: str | None = None
    try:
        while True:
            page_path = path + "&order=id.asc&limit=500"
            if cursor:
                page_path += "&id=gt." + urllib.parse.quote(cursor, safe="")
            _status, payload = rest_json(url, key, "GET", page_path)
            if not isinstance(payload, list):
                raise RuntimeError("unexpected registry payload")
            if not payload:
                break
            next_cursor = payload[-1].get("id")
            if not isinstance(next_cursor, str) or next_cursor == cursor:
                raise RuntimeError("registry page did not advance")
            rows.extend(payload)
            cursor = next_cursor
    except (urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as error:
        print(f"source registry unread ({error.__class__.__name__}); no fallback writes")
        return [], False
    return parse_source_rows(rows), True


def running_overlap(url: str, key: str, source_id: str, now: datetime) -> bool:
    cutoff = (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    path = (
        "/rest/v1/source_runs?select=id,started_at"
        f"&source_id=eq.{source_id}&status=eq.running&started_at=gte.{urllib.parse.quote(cutoff)}&limit=1"
    )
    _status, payload = rest_json(url, key, "GET", path)
    if not isinstance(payload, list) or not payload:
        return False
    started = payload[0].get("started_at")
    parsed = datetime.fromisoformat(started.replace("Z", "+00:00")) if isinstance(started, str) else None
    return overlap_active(parsed, now)


def last_succeeded_checkpoint(url: str, key: str, source_id: str) -> dict:
    path = (
        "/rest/v1/source_runs?select=checkpoint&source_id=eq."
        f"{source_id}&status=eq.succeeded&order=started_at.desc&limit=1"
    )
    _status, payload = rest_json(url, key, "GET", path)
    if not isinstance(payload, list) or not payload:
        return {}
    checkpoint = payload[0].get("checkpoint") or {}
    return checkpoint if isinstance(checkpoint, dict) else {}


def last_etag(url: str, key: str, source_id: str, discovered_count: int | None = None, checkpoint: dict | None = None) -> str | None:
    # A board that stored nothing must be read again. An earlier ETag would
    # hide rows the parser previously dropped, including HTTP apply links.
    if not discovered_count:
        return None
    if checkpoint is None:
        checkpoint = last_succeeded_checkpoint(url, key, source_id)
    etag = checkpoint.get("etag")
    return etag if isinstance(etag, str) and etag else None


def close_interrupted_runs(url: str, key: str, source_id: str, now: datetime) -> None:
    """A process that died left status running. Close it so the next sync can proceed."""
    cutoff = (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    rest_json(
        url,
        key,
        "PATCH",
        (
            "/rest/v1/source_runs?source_id=eq."
            f"{source_id}&status=eq.running&started_at=lt.{urllib.parse.quote(cutoff)}"
        ),
        {
            "status": "failed",
            "finished_at": now.isoformat(),
            "error": "interrupted",
            "checkpoint": {"interrupted": True},
        },
        prefer="return=minimal",
    )


def insert_run(url: str, key: str, source_id: str, status: str, checkpoint: dict | None = None) -> str | None:
    _status, payload = rest_json(
        url,
        key,
        "POST",
        "/rest/v1/source_runs",
        {"source_id": source_id, "status": status, "checkpoint": checkpoint or {}},
    )
    if isinstance(payload, list) and payload:
        return payload[0].get("id")
    return None


def finish_run(url: str, key: str, run_id: str, status: str, now: datetime, count: int | None, error: str | None, checkpoint: dict) -> None:
    rest_json(
        url,
        key,
        "PATCH",
        f"/rest/v1/source_runs?id=eq.{run_id}",
        {
            "status": status,
            "finished_at": now.isoformat(),
            "discovered_count": count,
            "error": (error or "")[:500] or None,
            "checkpoint": checkpoint,
        },
    )


def mark_source(url: str, key: str, source: dict, now: datetime, ok: bool, count: int | None) -> None:
    failures, health = next_health(int(source.get("consecutive_failures") or 0), ok)
    payload: dict = {
        "consecutive_failures": failures,
        "health": health,
        "last_attempted_at": now.isoformat(),
    }
    if ok:
        payload["last_successful_at"] = now.isoformat()
        if count is not None:
            payload["discovered_count"] = count
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{source['id']}", payload)


def upsert_rows(url: str, key: str, rows: list[dict]) -> None:
    if not rows:
        return
    grouped: dict[tuple[str, ...], list[dict]] = {}
    for row in rows:
        grouped.setdefault(tuple(sorted(row.keys())), []).append(row)
    for group in grouped.values():
        for start in range(0, len(group), 80):
            chunk = group[start : start + 80]
            rest_json(
                url,
                key,
                "POST",
                "/rest/v1/jobs?on_conflict=external_id",
                chunk,
                prefer="resolution=merge-duplicates,return=minimal",
            )


def touch_verified(url: str, key: str, source_id: str, now: datetime) -> None:
    rest_json(
        url,
        key,
        "PATCH",
        f"/rest/v1/jobs?source_id=eq.{source_id}",
        {"last_verified_at": now.isoformat()},
    )


def stored_external_ids(url: str, key: str, source_id: str) -> list[str]:
    found: list[str] = []
    offset = 0
    while True:
        path = (
            "/rest/v1/jobs?select=external_id"
            f"&source_id=eq.{source_id}&listing_status=not.in.(removed,closed)&limit=1000&offset={offset}"
        )
        _status, payload = rest_json(url, key, "GET", path)
        if not isinstance(payload, list) or not payload:
            break
        for item in payload:
            external_id = item.get("external_id")
            if isinstance(external_id, str):
                found.append(external_id)
        if len(payload) < 1000:
            break
        offset += 1000
    return found


def mark_removed(url: str, key: str, source_id: str, external_ids: list[str]) -> None:
    for start in range(0, len(external_ids), 40):
        chunk = external_ids[start : start + 40]
        quoted = ",".join(urllib.parse.quote(f'"{item}"', safe="") for item in chunk)
        path = f"/rest/v1/jobs?source_id=eq.{source_id}&external_id=in.({quoted})"
        rest_json(
            url,
            key,
            "PATCH",
            path,
            {"listing_status": "removed", "is_stale": True},
            prefer="return=minimal",
        )


def failure_name(error: Exception) -> str:
    code = getattr(error, "code", None)
    if code:
        return f"{error.__class__.__name__} {code}"
    return error.__class__.__name__


PAGED_PROVIDERS = {"lever", "smartrecruiters", "jsonld"}


def fetch_url(target: str, etag: str | None) -> tuple[str | None, str | None]:
    delay = 2.0
    last_error: Exception | None = None
    for attempt in (1, 2):
        try:
            body, new_etag = http_get(target, etag, TIMEOUT)
            return body, new_etag
        except NotModified:
            raise
        except urllib.error.HTTPError as error:
            last_error = error
            if attempt == 1 and error.code in {429, 500, 502, 503, 504}:
                time.sleep(delay)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            if attempt == 1:
                time.sleep(delay)
                continue
            raise
    if last_error:
        raise last_error
    raise RuntimeError("board fetch failed")


def fetch_board(source: dict, etag: str | None) -> tuple[str | None, str | None]:
    return fetch_url(list_url(source), etag)


class _SameHost(urllib.request.HTTPRedirectHandler):
    def __init__(self, host: str):
        super().__init__()
        self._host = host.lower()

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlparse(newurl)
        if parsed.scheme != "https" or parsed.username or (parsed.hostname or "").lower() != self._host:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_official_html(page_url: str) -> str:
    parsed = urllib.parse.urlparse(page_url)
    if parsed.scheme != "https" or parsed.username or not parsed.hostname:
        raise ValueError("refusing official page")
    opener = urllib.request.build_opener(_SameHost(parsed.hostname))
    request = urllib.request.Request(
        page_url,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html"},
    )
    with opener.open(request, timeout=TIMEOUT) as response:
        final = urllib.parse.urlparse(response.geturl())
        if final.scheme != "https" or (final.hostname or "").lower() != parsed.hostname.lower():
            raise ValueError("official page changed host")
        return response.read(1_000_000).decode("utf-8", "replace")


def remember_deadlines(url: str, key: str, rows: list[dict]) -> None:
    """Keep the previous deadline when a checked page states a different day."""
    for row in rows:
        external_id = row.get("external_id")
        new_deadline = row.get("application_deadline")
        if not isinstance(external_id, str) or not isinstance(new_deadline, str):
            continue
        path = (
            "/rest/v1/jobs?select=application_deadline,field_provenance,posted_at"
            f"&external_id=eq.{urllib.parse.quote(external_id)}&limit=1"
        )
        _status, payload = rest_json(url, key, "GET", path)
        if not isinstance(payload, list) or not payload:
            continue
        stored = payload[0]
        if isinstance(stored.get("posted_at"), str):
            row["posted_at"] = stored["posted_at"]
        provenance = stored.get("field_provenance") if isinstance(stored.get("field_provenance"), dict) else {}
        history = provenance.get("deadline_history") if isinstance(provenance.get("deadline_history"), list) else []
        old = stored.get("application_deadline")
        if isinstance(old, str) and old[:10] != new_deadline[:10]:
            history = [*history, {"previous": old, "next": new_deadline}][-8:]
        if history:
            merged = dict(row.get("field_provenance") or {})
            merged["deadline_history"] = history
            row["field_provenance"] = merged


def sync_official(url: str, key: str, source: dict, now: datetime, dry_run: bool) -> tuple[list[dict], bool]:
    """Read one catalog page. A missing phrase leaves the previous cycle in place."""
    label = f"official_page:{source['external_key']}"
    spec = program_by_key(source["external_key"])
    page_url = source.get("source_url") or ""
    if spec is None or page_url != spec["url"]:
        print(f"{label} skipped (not a checked program page)")
        return [], True
    if source.get("id") and not dry_run and running_overlap(url, key, source["id"], now):
        insert_run(url, key, source["id"], "skipped", {"reason": "overlap"})
        print(f"{label} skipped (already running)")
        return [], True
    run_id = insert_run(url, key, source["id"], "running") if source.get("id") and not dry_run else None
    try:
        html = fetch_official_html(page_url)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError) as error:
        print(f"{label} failed ({failure_name(error)})")
        if source.get("id") and not dry_run:
            mark_source(url, key, source, now, False, None)
            if run_id:
                finish_run(url, key, run_id, "failed", now, None, failure_name(error), {})
        return [], False
    row = extract_program(spec, html, now, source)
    if row is not None and row.get("verification_status") == "verified_source" and row.get("availability_state") in {"open", "upcoming"}:
        provenance = row.get("field_provenance") if isinstance(row.get("field_provenance"), dict) else {}
        evidence = provenance.get("deadline") if isinstance(provenance.get("deadline"), str) else ""
        if row.get("availability_state") == "upcoming":
            evidence = "The official page still contains the required phrases. The application window is not open, so this row is not a confirmed vacancy."
        row["health_checked_at"] = now.isoformat()
        row["health_method"] = "official_page"
        row["health_confidence"] = "high"
        row["health_evidence"] = (evidence or "The official page still contains the required phrases and an open application window.")[:500]
        row["link_health"] = "working"
        row["health_http_status"] = 200
        row["health_final_url"] = page_url
    if row is None:
        print(f"{label} phrases missing; previous rows left in place")
        if source.get("id") and not dry_run:
            mark_source(url, key, source, now, True, 0)
            if run_id:
                finish_run(url, key, run_id, "succeeded", now, 0, None, {"complete": False, "phrases_missing": True})
        return [], True
    rows = [row]
    if dry_run:
        emit_dedup_rows(rows)
        print(f"{label} stored=1 complete=False")
        return rows, True
    try:
        remember_deadlines(url, key, rows)
        upsert_rows(url, key, rows)
    except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
        print(f"{label} failed ({failure_name(error)})")
        if source.get("id"):
            mark_source(url, key, source, now, False, None)
            if run_id:
                finish_run(url, key, run_id, "failed", now, None, failure_name(error), {})
        return [], False
    if source.get("id"):
        mark_source(url, key, source, now, True, 1)
        if run_id:
            finish_run(url, key, run_id, "succeeded", now, 1, None, {"complete": False, "listed": 1})
    print(f"{label} stored=1 complete=False")
    return rows, True


def emit_dedup_rows(rows: list[dict]) -> None:
    """Identifiers only. Dry-run uses these for duplicate counts and does not write them."""
    for row in rows:
        external_id = str(row.get("external_id") or "")
        if not external_id:
            continue
        print("dedup-row " + json.dumps({
            "external_id": external_id,
            "apply_url": str(row.get("apply_url") or ""),
            "country": row.get("country"),
            "opportunity_type": row.get("opportunity_type"),
            "provider": row.get("source_ats") or row.get("provider"),
        }, separators=(",", ":")))


def sync_source(url: str, key: str, source: dict, now: datetime, dry_run: bool, pacer: HostPacer | None = None) -> tuple[list[dict], bool]:
    label = f"{source['provider']}:{source['external_key']}"
    if source["provider"] == "official_page":
        return sync_official(url, key, source, now, dry_run)
    if source["provider"] not in ADAPTERS or not slug_ok(source["external_key"]):
        print(f"{label} skipped (unsupported)")
        return [], False
    if source.get("id") and not dry_run and running_overlap(url, key, source["id"], now):
        insert_run(url, key, source["id"], "skipped", {"reason": "overlap"})
        print(f"{label} skipped (already running)")
        return [], True
    run_id = None
    if source.get("id") and not dry_run:
        run_id = insert_run(url, key, source["id"], "running")
    previous: dict = {}
    resumed_feed = False
    if source.get("id") and not dry_run:
        try:
            close_interrupted_runs(url, key, source["id"], now)
            previous = last_succeeded_checkpoint(url, key, source["id"])
        except (urllib.error.URLError, TimeoutError, RuntimeError):
            previous = {}
        if previous.get("complete") is False and isinstance(previous.get("resume_offset"), int):
            source["resume_offset"] = previous["resume_offset"]
        if previous.get("complete") is False and isinstance(previous.get("resume_url"), str):
            source["source_url"] = previous["resume_url"]
            resumed_feed = True
    etag = last_etag(url, key, source["id"], source.get("discovered_count"), previous) if source.get("id") and not dry_run else None
    paged = source["provider"] in PAGED_PROVIDERS
    new_etag = None
    try:
        if paged:
            # One rate budget per board, including pagination and detail reads.
            interval = 60 / max(1, int(source.get("rate_limit_per_minute") or 30))
            last_fetch = 0.0

            def live(page_url: str) -> str:
                nonlocal last_fetch
                if pacer is not None:
                    pacer.wait()
                else:
                    remaining = interval - (time.monotonic() - last_fetch)
                    if last_fetch and remaining > 0:
                        time.sleep(remaining)
                    last_fetch = time.monotonic()
                page, _ignored = fetch_url(page_url, None)
                return page or ""

            rows, listed_ids, complete = ADAPTERS[source["provider"]](live, source, now)
            if resumed_feed:
                complete = False
        else:
            if pacer is not None:
                pacer.wait()
            body, new_etag = fetch_board(source, etag)
            rows, listed_ids, complete = ADAPTERS[source["provider"]](lambda _url: body or "", source, now)
    except NotModified:
        print(f"{label} not modified")
        if source.get("id") and not dry_run:
            touch_verified(url, key, source["id"], now)
            mark_source(url, key, source, now, True, source.get("discovered_count"))
            if run_id:
                finish_run(url, key, run_id, "succeeded", now, source.get("discovered_count"), None, {"etag": etag, "not_modified": True})
        return [], True
    except (json.JSONDecodeError, KeyError, TypeError, ValueError, urllib.error.URLError, urllib.error.HTTPError, TimeoutError, RuntimeError) as error:
        print(f"{label} failed ({failure_name(error)})")
        if source.get("id") and not dry_run:
            mark_source(url, key, source, now, False, None)
            if run_id:
                finish_run(url, key, run_id, "failed", now, None, failure_name(error), {})
        return [], False
    rows = dedupe_rows(rows)
    print(f"{label} stored={len(rows)} listed={len(listed_ids)} complete={complete}")
    if dry_run:
        emit_dedup_rows(rows)
        return rows, True
    try:
        if "student_programs" in (source.get("categories") or []):
            remember_deadlines(url, key, rows)
        upsert_rows(url, key, rows)
    except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
        print(f"{label} failed ({failure_name(error)})")
        if source.get("id"):
            mark_source(url, key, source, now, False, None)
            if run_id:
                finish_run(url, key, run_id, "failed", now, None, failure_name(error), {})
        return [], False
    removed: list[str] = []
    removal_error = None
    existing: list[str] = []
    if source.get("id") and complete:
        try:
            existing = stored_external_ids(url, key, source["id"])
            removed = missing_listing_ids(existing, listed_ids, True)
            blocked = removal_blocked(len(listed_ids), previous.get("listed"))
            if blocked:
                print(f"{label} removal skipped ({blocked}); listed={len(listed_ids)} previous={previous.get('listed')}")
                removed = []
            elif removed:
                mark_removed(url, key, source["id"], removed)
                print(f"{label} removed={len(removed)}")
            elif not listed_ids and existing:
                print(f"{label} empty board; stored listings left in place")
        except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
            removal_error = failure_name(error)
            print(f"{label} removal skipped ({removal_error})")
    if source.get("id"):
        mark_source(url, key, source, now, True, len(rows))
        if run_id:
            checkpoint = {"listed": len(listed_ids), "removed": len(removed), "complete": complete}
            if new_etag:
                checkpoint["etag"] = new_etag
            if removal_error:
                checkpoint["removal_error"] = removal_error
            if isinstance(source.get("resume_offset"), int):
                checkpoint["resume_offset"] = source["resume_offset"]
            if isinstance(source.get("resume_url"), str):
                checkpoint["resume_url"] = source["resume_url"]
            if not complete:
                checkpoint["incomplete"] = True
            finish_run(url, key, run_id, "succeeded", now, len(rows), removal_error, checkpoint)
    return rows, True


def rss_portal(url: str) -> str:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host == "linkedin.com" or host.endswith(".linkedin.com"):
        return "LinkedIn Feed"
    if host == "naukri.com" or host.endswith(".naukri.com"):
        return "Naukri Feed"
    return "Alert feed"


def rss_rows(url: str, now: datetime) -> list[dict]:
    if aggregator_block(url):
        return []
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or parsed.username or host in {"localhost", "metadata.google.internal"} or host.endswith(".local") or host.endswith(".internal"):
        return []
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/atom+xml, text/xml"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        raw = response.read().decode("utf-8", "replace")
    root = ET.fromstring(raw)
    rows = []
    portal = rss_portal(url)
    for item in root.findall(".//item") + root.findall(".//{http://www.w3.org/2005/Atom}entry"):
        title = (item.findtext("title") or item.findtext("{http://www.w3.org/2005/Atom}title") or "").strip()
        link = item.findtext("link") or ""
        if not link:
            link_node = item.find("{http://www.w3.org/2005/Atom}link")
            link = link_node.get("href") if link_node is not None else ""
        description = item.findtext("description") or item.findtext("{http://www.w3.org/2005/Atom}summary") or ""
        facts = classify_location(f"{title} {description}")
        if not facts["keep"] or not str(link).startswith("https://"):
            continue
        company = title.split(" at ")[-1].strip()[:80] if " at " in title else host
        snippet = plain_text(description or title)
        experience = infer_experience(title, snippet)
        posted = now
        row = {
            "external_id": f"rss:{hashlib.sha256(link.encode()).hexdigest()[:16]}",
            "company": company,
            "title": title[:180] or "Untitled role",
            "location": (title + " " + description).strip()[:180],
            "apply_url": link,
            "source_ats": "rss",
            "description_snippet": snippet,
            "posted_at": posted.isoformat(),
            "is_stale": False,
            "role_category": infer_role(title, snippet),
            "experience_band": experience,
            "city": facts["city"],
            "company_type": "Product Company",
            "source_portal": portal,
            "freshness_status": "Fresh (<7d)",
            "opportunity_type": infer_type(title),
            "country": facts["country"],
            "work_arrangement": facts["work_arrangement"],
            "remote_eligibility": facts["remote_eligibility"],
            "official_source_url": link,
            "listing_status": "unverified",
            "verification_status": "unverified",
            "last_verified_at": now.isoformat(),
            "field_provenance": {"location": "feed_text", "published_at": "absent"},
        }
        if experience != "Not stated":
            row["experience_level"] = experience
        rows.append(row)
    return rows


def main(argv: list[str] | None = None) -> int:
    args = list(argv if argv is not None else sys.argv[1:])
    mode = os.environ.get("GROW_TRACK_PIPELINE_MODE", "").strip().lower()
    if mode == "plan":
        print(json.dumps({"status": "planned", "writes": 0, "executed": False}))
        return 0
    if mode == "dry-run" and "--dry-run" not in args:
        args.append("--dry-run")
    dry_run = "--dry-run" in args
    kind = None
    if "--kind" in args:
        index = args.index("--kind")
        kind = args[index + 1] if index + 1 < len(args) else ""
        if kind not in {"boards", "research"}:
            print("kind must be boards or research", file=sys.stderr)
            return 1
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    now = datetime.now(timezone.utc)
    sources, from_db = load_sources(url, key)
    if not from_db:
        return 1
    if kind:
        sources = [source for source in sources if source_group(source) == kind]
    if "--only" in args:
        index = args.index("--only")
        raw = args[index + 1] if index + 1 < len(args) else ""
        wanted = {tuple(item.split(":", 1)) for item in raw.split(",") if ":" in item}
        sources = [source for source in sources if (source.get("provider"), source.get("external_key")) in wanted]
        if not sources:
            print("No enabled source matched --only.", file=sys.stderr)
            return 1
    if "--due" in args:
        before = len(sources)
        sources = [
            source
            for source in sources
            if source_due(source.get("last_successful_at"), source.get("polling_interval_hours"), now)
        ]
        print(f"due {len(sources)} of {before}")
    failures = 0
    attempted = 0
    # Imported so a disabled announcement adapter is part of the package, never called.
    _ = announcement_rows
    resume_id = None
    if "--resume-run" in args:
        index = args.index("--resume-run")
        resume_id = args[index + 1] if index + 1 < len(args) else ""
    progress_path = root / "scripts" / ".fetch-progress.json"
    saved: dict = {}
    if resume_id:
        try:
            saved = json.loads(progress_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            saved = {}
    done = checkpoint_done(saved, resume_id)
    pending = []
    for source in sources:
        label = f"{source.get('provider')}:{source.get('external_key')}"
        if label in done:
            print(f"{label} checkpoint-skip")
            continue
        pending.append(source)
    concurrency = fetch_concurrency()
    pacers: dict[str, HostPacer] = {}
    pacer_lock = threading.Lock()

    def pacer_for(source: dict) -> HostPacer:
        host = source_host(source)
        rate = int(source.get("rate_limit_per_minute") or 30)
        interval = 60 / max(rate, 1)
        with pacer_lock:
            current = pacers.get(host)
            if current is None:
                current = HostPacer(interval)
                pacers[host] = current
            elif interval > current.interval:
                current.interval = interval
            return current

    def one(source: dict) -> tuple[str, bool]:
        label = f"{source.get('provider')}:{source.get('external_key')}"
        _rows, ok = sync_source(url, key, source, now, dry_run, pacer_for(source))
        return label, ok

    for label, ok in run_bounded(pending, one, concurrency):
        attempted += 1
        if not ok:
            failures += 1
        elif resume_id:
            done.add(label)
    if resume_id:
        progress_path.write_text(json.dumps({"run_id": resume_id, "done": sorted(done)}), encoding="utf-8")
    print(f"summary attempted={attempted} failed={failures} concurrency={concurrency}")
    if kind:
        if dry_run:
            print("dry-run finished; no database writes")
        if attempted and failures == attempted:
            return 1
        return 0
    for feed in filter(None, os.environ.get("JOB_RSS_URLS", "").split(",")):
        feed = feed.strip()
        refused = aggregator_block(feed)
        if refused:
            print("rss refused: aggregator terms do not allow an employer copy")
            continue
        try:
            found = dedupe_rows(rss_rows(feed, now))
            print(f"rss {rss_portal(feed)} {len(found)}")
            if not dry_run:
                upsert_rows(url, key, found)
        except (urllib.error.URLError, TimeoutError, ET.ParseError, ValueError) as error:
            print(f"rss failed ({error.__class__.__name__})")
    if dry_run:
        print("dry-run finished; no database writes")
    if attempted and failures == attempted:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
