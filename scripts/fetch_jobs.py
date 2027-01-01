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
from datetime import datetime, timezone
from pathlib import Path

from ingest.budget import (
    DEFAULT_BUDGET_SECONDS,
    DEFAULT_SOURCE_SECONDS,
    SourceBudgetExceeded,
    heartbeat_live,
    interrupted_run_body,
    positive_seconds,
)
from ingest.normalize import classify_location, infer_experience, infer_role, infer_type, plain_text
from ingest.pacing import HostPacer, checkpoint_done, fetch_concurrency, run_guarded, source_host
from ingest.programs import extract_program, program_by_key
from ingest.providers import ADAPTERS, TIMEOUT, announcement_rows, list_url
from ingest.registry import (
    NotModified,
    dedupe_rows,
    http_get,
    missing_listing_ids,
    next_health,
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
    """True when a live heartbeat still owns this source. A cancelled run has none."""
    path = (
        "/rest/v1/source_runs?select=id,checkpoint"
        f"&source_id=eq.{source_id}&status=eq.running&limit=5"
    )
    _status, payload = rest_json(url, key, "GET", path)
    if not isinstance(payload, list):
        return False
    return any(heartbeat_live(row.get("checkpoint"), now) for row in payload if isinstance(row, dict))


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


def release_stale_runs(url: str, key: str, source_id: str | None, now: datetime) -> int:
    """Mark dead running rows failed. The patch touches source_runs only, never jobs."""
    path = "/rest/v1/source_runs?select=id,checkpoint&status=eq.running&order=started_at.asc&limit=500"
    if source_id:
        path = (
            "/rest/v1/source_runs?select=id,checkpoint"
            f"&source_id=eq.{source_id}&status=eq.running&limit=20"
        )
    _status, payload = rest_json(url, key, "GET", path)
    if not isinstance(payload, list):
        return 0
    released = 0
    for row in payload:
        if not isinstance(row, dict) or heartbeat_live(row.get("checkpoint"), now):
            continue
        run_id = row.get("id")
        if not isinstance(run_id, str):
            continue
        rest_json(
            url,
            key,
            "PATCH",
            f"/rest/v1/source_runs?id=eq.{run_id}",
            interrupted_run_body(row.get("checkpoint"), now),
            prefer="return=minimal",
        )
        released += 1
    return released


def another_ingestion_is_live(url: str, key: str, now: datetime) -> bool:
    """Wait out a just-cancelled heartbeat, then refuse to write beside a live run."""
    deadline = time.monotonic() + 130
    while True:
        moment = now
        path = "/rest/v1/source_runs?select=id,checkpoint&status=eq.running&order=started_at.asc&limit=500"
        _status, payload = rest_json(url, key, "GET", path)
        rows = payload if isinstance(payload, list) else []
        live = False
        for row in rows:
            if not isinstance(row, dict):
                continue
            if heartbeat_live(row.get("checkpoint"), moment):
                live = True
                continue
            run_id = row.get("id")
            if not isinstance(run_id, str):
                continue
            rest_json(
                url,
                key,
                "PATCH",
                f"/rest/v1/source_runs?id=eq.{run_id}",
                interrupted_run_body(row.get("checkpoint"), moment),
                prefer="return=minimal",
            )
        if not live:
            return False
        if time.monotonic() >= deadline:
            print("ingestion already running; this process will not write", flush=True)
            return True
        time.sleep(10)
        now = datetime.now(timezone.utc)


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
    # `now` is the catalog clock captured at start. finished_at is the real completion time.
    moment = datetime.now(timezone.utc)
    if moment < now:
        moment = now
    rest_json(
        url,
        key,
        "PATCH",
        f"/rest/v1/source_runs?id=eq.{run_id}",
        {
            "status": status,
            "finished_at": moment.isoformat(),
            "discovered_count": count,
            "error": (error or "")[:500] or None,
            "checkpoint": checkpoint,
        },
        prefer="return=minimal",
    )


def mark_source(
    url: str,
    key: str,
    source: dict,
    now: datetime,
    ok: bool,
    count: int | None,
    advance_success: bool = True,
) -> None:
    moment = datetime.now(timezone.utc)
    if moment < now:
        moment = now
    failures, health = next_health(int(source.get("consecutive_failures") or 0), ok)
    payload: dict = {
        "consecutive_failures": failures,
        "health": health,
        "last_attempted_at": moment.isoformat(),
    }
    if ok and advance_success:
        payload["last_successful_at"] = moment.isoformat()
        if count is not None:
            payload["discovered_count"] = count
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{source['id']}", payload, prefer="return=minimal")


class UpsertInterrupted(RuntimeError):
    def __init__(self, written: int, cause: Exception) -> None:
        super().__init__(str(cause))
        self.written = written


UPSERT_CHUNK = 200


def upsert_rows(url: str, key: str, rows: list[dict]) -> int:
    """Accept rows in list order. The return value is a prefix the database accepted."""
    if not rows:
        return 0
    written = 0
    chunk: list[dict] = []
    chunk_keys: tuple[str, ...] | None = None

    def flush() -> None:
        nonlocal written, chunk
        if not chunk:
            return
        rest_json(
            url,
            key,
            "POST",
            "/rest/v1/jobs?on_conflict=external_id",
            chunk,
            prefer="resolution=merge-duplicates,return=minimal",
        )
        written += len(chunk)
        chunk = []

    try:
        for row in rows:
            keys = tuple(sorted(row.keys()))
            if chunk and (keys != chunk_keys or len(chunk) >= UPSERT_CHUNK):
                flush()
            chunk_keys = keys
            chunk.append(row)
        flush()
    except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
        raise UpsertInterrupted(written, error) from error
    return written


def touch_verified(url: str, key: str, source_id: str, now: datetime) -> None:
    rest_json(
        url,
        key,
        "PATCH",
        f"/rest/v1/jobs?source_id=eq.{source_id}",
        {"last_verified_at": now.isoformat()},
        prefer="return=minimal",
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
    delay = 1.0
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            body, new_etag = http_get(target, etag, TIMEOUT)
            return body, new_etag
        except NotModified:
            raise
        except urllib.error.HTTPError as error:
            last_error = error
            if attempt < 2 and error.code in {429, 500, 502, 503, 504}:
                time.sleep(delay)
                delay = min(delay * 2, 8)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            if attempt < 2:
                time.sleep(delay)
                delay = min(delay * 2, 8)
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
    targets = [
        row
        for row in rows
        if isinstance(row.get("external_id"), str) and isinstance(row.get("application_deadline"), str)
    ]
    for start in range(0, len(targets), 40):
        chunk = targets[start : start + 40]
        quoted = ",".join(urllib.parse.quote(f'"{row["external_id"]}"', safe="") for row in chunk)
        path = (
            "/rest/v1/jobs?select=external_id,application_deadline,field_provenance,posted_at"
            f"&external_id=in.({quoted})"
        )
        _status, payload = rest_json(url, key, "GET", path)
        stored_by_id = {}
        if isinstance(payload, list):
            for item in payload:
                external_id = item.get("external_id") if isinstance(item, dict) else None
                if isinstance(external_id, str):
                    stored_by_id[external_id] = item
        for row in chunk:
            stored = stored_by_id.get(row["external_id"])
            if not isinstance(stored, dict):
                continue
            if isinstance(stored.get("posted_at"), str):
                row["posted_at"] = stored["posted_at"]
            provenance = stored.get("field_provenance") if isinstance(stored.get("field_provenance"), dict) else {}
            history = provenance.get("deadline_history") if isinstance(provenance.get("deadline_history"), list) else []
            old = stored.get("application_deadline")
            new_deadline = row.get("application_deadline")
            if isinstance(old, str) and isinstance(new_deadline, str) and old[:10] != new_deadline[:10]:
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


def latest_resume_checkpoint(url: str, key: str, source_id: str) -> dict:
    """The newest unfinished checkpoint, including a run the previous process did not finish."""
    path = (
        "/rest/v1/source_runs?select=checkpoint&source_id=eq."
        f"{source_id}&status=in.(succeeded,failed)&order=started_at.desc&limit=1"
    )
    _status, payload = rest_json(url, key, "GET", path)
    if not isinstance(payload, list) or not payload:
        return {}
    checkpoint = payload[0].get("checkpoint") or {}
    if not isinstance(checkpoint, dict) or checkpoint.get("complete") is True:
        return {}
    return checkpoint


class RunPulse:
    """Keep the open checkpoint on committed rows while a board is still being read.

    Heartbeats copy the last remembered checkpoint. They do not read fetched
    cursors, and a snapshot from before the latest commit is not written.
    """

    def __init__(self, url: str, key: str, run_id: str | None, source: dict) -> None:
        self.url = url
        self.key = key
        self.run_id = run_id
        self.source = source
        self.stop = threading.Event()
        self.lock = threading.Lock()
        self.thread: threading.Thread | None = None
        self.revision = 0
        self.sealed = False
        self.committed: dict = {}

    def _durable_fallback(self) -> dict:
        checkpoint: dict = {}
        detail = self.source.get("detail_resume_id")
        if isinstance(detail, str) and detail:
            checkpoint["detail_resume_id"] = detail
        offset = self.source.get("resume_offset")
        if isinstance(offset, int):
            checkpoint["resume_offset"] = offset
        resume_url = self.source.get("resume_url")
        if isinstance(resume_url, str) and resume_url:
            checkpoint["resume_url"] = resume_url
        return checkpoint

    def _heartbeat_body(self) -> dict | None:
        if self.committed.get("complete") is True:
            return None
        body = dict(self.committed) if self.committed else self._durable_fallback()
        for key in list(body):
            if str(key).startswith("fetched_") or str(key).startswith("clear_"):
                body.pop(key, None)
        body.pop("heartbeat", None)
        body["heartbeat"] = datetime.now(timezone.utc).isoformat()
        body["complete"] = False
        return body

    def _patch(self, checkpoint: dict) -> None:
        if not self.run_id:
            return
        try:
            rest_json(
                self.url,
                self.key,
                "PATCH",
                f"/rest/v1/source_runs?id=eq.{self.run_id}",
                {"checkpoint": checkpoint},
                prefer="return=minimal",
            )
        except (urllib.error.URLError, TimeoutError, RuntimeError, OSError):
            return

    def _offer_locked(self, revision: int, _body: dict) -> bool:
        if self.stop.is_set() or self.sealed or revision != self.revision or not self.run_id:
            return False
        current = self._heartbeat_body()
        if current is None:
            return False
        self._patch(current)
        return True

    def offer_heartbeat(self, revision: int, body: dict) -> bool:
        """Write the committed checkpoint only when `revision` is still current."""
        with self.lock:
            return self._offer_locked(revision, body)

    def remember(self, checkpoint: dict) -> None:
        """Record committed fields. Does not by itself prove the database stored them."""
        with self.lock:
            if self.sealed:
                return
            self.revision += 1
            stored = {
                key: value
                for key, value in checkpoint.items()
                if not str(key).startswith("fetched_") and not str(key).startswith("clear_")
            }
            stored.pop("heartbeat", None)
            self.committed = stored

    def persist(self, checkpoint: dict) -> None:
        """Store a committed checkpoint and invalidate heartbeats snapshotted before it."""
        with self.lock:
            if self.sealed:
                return
            self.revision += 1
            stored = {
                key: value
                for key, value in checkpoint.items()
                if not str(key).startswith("fetched_") and not str(key).startswith("clear_")
            }
            stored.pop("heartbeat", None)
            self.committed = stored
            self._patch(stored)

    def send(self) -> None:
        with self.lock:
            self._offer_locked(self.revision, {})

    def start(self) -> None:
        if not self.run_id:
            return

        def loop() -> None:
            while not self.stop.wait(30):
                self.send()

        self.thread = threading.Thread(target=loop, name="ingest-heartbeat", daemon=True)
        self.thread.start()

    def halt(self) -> None:
        self.stop.set()
        with self.lock:
            self.sealed = True
            self.revision += 1
        if self.thread is not None:
            self.thread.join(timeout=2)
            self.thread = None


def apply_resume(source: dict, cursor: dict) -> bool:
    resumed_feed = False
    if cursor.get("complete") is False and isinstance(cursor.get("resume_offset"), int):
        source["resume_offset"] = cursor["resume_offset"]
    if cursor.get("complete") is not True and isinstance(cursor.get("detail_resume_id"), str):
        source["detail_resume_id"] = cursor["detail_resume_id"]
    if cursor.get("complete") is False and isinstance(cursor.get("resume_url"), str):
        source["source_url"] = cursor["resume_url"]
        resumed_feed = True
    return resumed_feed


def _smartrecruiters_posting_id(row: dict) -> str | None:
    external_id = str(row.get("external_id") or "")
    prefix = "smartrecruiters:"
    if not external_id.startswith(prefix):
        return None
    _token, separator, posting = external_id[len(prefix):].partition(":")
    if not separator or not posting:
        return None
    return posting


def _committed_detail_cursor(source: dict, rows: list[dict], accepted: int) -> str | None:
    """Latest stored posting that is still before any unresolved detail failure.

    Rows collected after a failed detail stay in `rows`, but they must not
    become the resume cursor. The uncommitted tail is excluded as well.
    """
    if accepted <= 0:
        return None
    unresolved = source.get("unresolved_detail_id")
    end = accepted
    if isinstance(unresolved, str) and unresolved:
        fetched = source.get("fetched_detail_resume_id")
        fetched = fetched if isinstance(fetched, str) and fetched else None
        end = 0
        if fetched:
            matched = None
            for index, row in enumerate(rows):
                if _smartrecruiters_posting_id(row) == fetched:
                    matched = index
                    break
            if matched is None:
                # The last resolved posting has no stored row. Do not guess
                # that a later accepted row is still in front of the hole.
                end = 0
            elif matched >= accepted:
                end = accepted
            else:
                end = matched + 1
    if end <= 0:
        return None
    return _smartrecruiters_posting_id(rows[end - 1])


def commit_resume_cursors(source: dict, rows: list[dict], written: int) -> None:
    """Move durable cursors only across rows the database has accepted.

    The cursor stops at the earlier of the first unresolved detail failure
    and the first uncommitted row. Later rows that were stored after a hole
    are upserted again on resume. Merge-on-external_id keeps that to one listing.
    """
    accepted = written if written > 0 else 0
    if accepted > len(rows):
        accepted = len(rows)
    full = accepted == len(rows)
    unresolved = isinstance(source.get("unresolved_detail_id"), str) and bool(source.get("unresolved_detail_id"))
    posting = _committed_detail_cursor(source, rows, accepted)
    fetched_offset = source.pop("fetched_resume_offset", None)
    clear_offset = source.pop("clear_resume_offset", None)
    fetched_url = source.pop("fetched_resume_url", None)
    clear_url = source.pop("clear_resume_url", None)
    clear_detail = source.pop("clear_detail_resume", None)
    source.pop("fetched_detail_resume_id", None)
    source.pop("unresolved_detail_id", None)
    if full and clear_detail and not unresolved:
        source.pop("detail_resume_id", None)
    elif posting:
        source["detail_resume_id"] = posting
    if not full or unresolved:
        return
    if isinstance(fetched_offset, int):
        source["resume_offset"] = fetched_offset
    elif clear_offset:
        source.pop("resume_offset", None)
    if isinstance(fetched_url, str) and fetched_url:
        source["resume_url"] = fetched_url
    elif clear_url:
        source.pop("resume_url", None)


def progress_checkpoint(source: dict, **extra: object) -> dict:
    checkpoint = {"complete": False}
    checkpoint.update(extra)
    if isinstance(source.get("detail_resume_id"), str) and source["detail_resume_id"]:
        checkpoint["detail_resume_id"] = source["detail_resume_id"]
    if isinstance(source.get("resume_offset"), int):
        checkpoint["resume_offset"] = source["resume_offset"]
    if isinstance(source.get("resume_url"), str) and source["resume_url"]:
        checkpoint["resume_url"] = source["resume_url"]
    return checkpoint


def sync_source(
    url: str,
    key: str,
    source: dict,
    now: datetime,
    dry_run: bool,
    pacer: HostPacer | None = None,
    deadlines: tuple[float, float] | None = None,
) -> tuple[list[dict], str]:
    label = f"{source['provider']}:{source['external_key']}"
    if source["provider"] == "official_page":
        rows, ok = sync_official(url, key, source, now, dry_run)
        return rows, "ok" if ok else "failed"
    if source["provider"] not in ADAPTERS or not slug_ok(source["external_key"]):
        print(f"{label} skipped (unsupported)", flush=True)
        return [], "failed"
    previous: dict = {}
    resume_from: dict = {}
    if source.get("id") and not dry_run:
        try:
            release_stale_runs(url, key, source["id"], now)
            previous = last_succeeded_checkpoint(url, key, source["id"])
            resume_from = latest_resume_checkpoint(url, key, source["id"])
        except (urllib.error.URLError, TimeoutError, RuntimeError):
            previous = {}
            resume_from = {}
        if running_overlap(url, key, source["id"], now):
            insert_run(url, key, source["id"], "skipped", {"reason": "overlap"})
            print(f"{label} skipped (already running)", flush=True)
            return [], "skipped"
    resumed_feed = apply_resume(source, resume_from or previous)
    run_id = None
    opening = {"complete": False}
    if source.get("id") and not dry_run:
        opening = {"heartbeat": datetime.now(timezone.utc).isoformat(), "complete": False}
        if isinstance(source.get("detail_resume_id"), str) and source["detail_resume_id"]:
            opening["detail_resume_id"] = source["detail_resume_id"]
        if isinstance(source.get("resume_offset"), int):
            opening["resume_offset"] = source["resume_offset"]
        if isinstance(source.get("resume_url"), str) and source["resume_url"]:
            opening["resume_url"] = source["resume_url"]
        run_id = insert_run(url, key, source["id"], "running", opening)
    pulse = RunPulse(url, key, run_id, source)
    pulse.remember(opening)
    pulse.start()

    def close_run(status: str, count: int | None, error: str | None, checkpoint: dict) -> None:
        pulse.halt()
        if run_id:
            finish_run(url, key, run_id, status, now, count, error, checkpoint)

    def ensure_budget() -> None:
        if deadlines is None:
            return
        source_deadline, run_deadline = deadlines
        if time.monotonic() >= source_deadline or time.monotonic() >= run_deadline:
            raise SourceBudgetExceeded()

    etag = last_etag(url, key, source["id"], source.get("discovered_count"), previous) if source.get("id") and not dry_run else None
    paged = source["provider"] in PAGED_PROVIDERS
    new_etag = None
    try:
        try:
            ensure_budget()
            if paged:
                # One rate budget per board, including pagination and detail reads.
                interval = 60 / max(1, int(source.get("rate_limit_per_minute") or 30))
                last_fetch = 0.0

                def live(page_url: str) -> str:
                    nonlocal last_fetch
                    ensure_budget()
                    if pacer is not None:
                        pacer.wait()
                    else:
                        remaining = interval - (time.monotonic() - last_fetch)
                        if last_fetch and remaining > 0:
                            time.sleep(remaining)
                        last_fetch = time.monotonic()
                    ensure_budget()
                    page, _ignored = fetch_url(page_url, None)
                    return page or ""

                rows, listed_ids, complete = ADAPTERS[source["provider"]](live, source, now)
                if resumed_feed:
                    complete = False
            else:
                if pacer is not None:
                    pacer.wait()
                ensure_budget()
                body, new_etag = fetch_board(source, etag)
                rows, listed_ids, complete = ADAPTERS[source["provider"]](lambda _url: body or "", source, now)
        except NotModified:
            print(f"{label} not modified", flush=True)
            if source.get("id") and not dry_run:
                touch_verified(url, key, source["id"], now)
                mark_source(url, key, source, now, True, source.get("discovered_count"))
                close_run("succeeded", source.get("discovered_count"), None, {"etag": etag, "not_modified": True, "parsed": 0, "written": 0})
            else:
                pulse.halt()
            return [], "ok"
        except SourceBudgetExceeded:
            print(f"{label} paused (budget)", flush=True)
            if source.get("id") and not dry_run:
                mark_source(url, key, source, now, True, None, advance_success=False)
                close_run("failed", None, "paused", progress_checkpoint(source, paused="budget"))
            else:
                pulse.halt()
            return [], "paused"
        except (json.JSONDecodeError, KeyError, TypeError, ValueError, urllib.error.URLError, urllib.error.HTTPError, TimeoutError, RuntimeError) as error:
            print(f"{label} failed ({failure_name(error)})", flush=True)
            if source.get("id") and not dry_run:
                mark_source(url, key, source, now, False, None)
                close_run("failed", None, failure_name(error), progress_checkpoint(source))
            else:
                pulse.halt()
            return [], "failed"
        rows = dedupe_rows(rows)
        print(f"{label} parsed={len(rows)} listed={len(listed_ids)} complete={complete}", flush=True)
        if dry_run:
            emit_dedup_rows(rows)
            pulse.halt()
            return rows, "ok"
        written = 0
        try:
            if "student_programs" in (source.get("categories") or []):
                remember_deadlines(url, key, rows)
            written = upsert_rows(url, key, rows)
        except UpsertInterrupted as error:
            written = error.written
            commit_resume_cursors(source, rows, written)
            print(f"{label} written={written} parsed={len(rows)} failed ({failure_name(error)})", flush=True)
            checkpoint = progress_checkpoint(source, parsed=len(rows), written=written, listed=len(listed_ids))
            if source.get("id"):
                pulse.persist(checkpoint)
                mark_source(url, key, source, now, False, None)
                close_run("failed", len(rows), failure_name(error), checkpoint)
            else:
                pulse.halt()
            return rows, "failed"
        commit_resume_cursors(source, rows, written)
        print(f"{label} written={written} parsed={len(rows)}", flush=True)
        if run_id:
            pulse.persist(progress_checkpoint(source, parsed=len(rows), written=written, listed=len(listed_ids)))
        if not complete:
            if source.get("id") and not dry_run:
                mark_source(url, key, source, now, True, None, advance_success=False)
                close_run(
                    "failed",
                    len(rows),
                    "paused",
                    progress_checkpoint(source, parsed=len(rows), written=written, listed=len(listed_ids), paused="partial"),
                )
            else:
                pulse.halt()
            print(f"{label} paused (partial); listings not removed", flush=True)
            return rows, "paused"
        removed: list[str] = []
        removal_error = None
        if source.get("id"):
            try:
                existing = stored_external_ids(url, key, source["id"])
                removed = missing_listing_ids(existing, listed_ids, True)
                blocked = removal_blocked(len(listed_ids), previous.get("listed"))
                if blocked:
                    print(
                        f"{label} removal skipped ({blocked}); listed={len(listed_ids)} previous={previous.get('listed')}",
                        flush=True,
                    )
                    removed = []
                elif removed:
                    mark_removed(url, key, source["id"], removed)
                    print(f"{label} removed={len(removed)}", flush=True)
                elif not listed_ids and existing:
                    print(f"{label} empty board; stored listings left in place", flush=True)
            except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
                removal_error = failure_name(error)
                print(f"{label} removal skipped ({removal_error})", flush=True)
            mark_source(url, key, source, now, True, len(rows))
            checkpoint = {
                "listed": len(listed_ids),
                "removed": len(removed),
                "complete": True,
                "parsed": len(rows),
                "written": written,
            }
            if new_etag:
                checkpoint["etag"] = new_etag
            if removal_error:
                checkpoint["removal_error"] = removal_error
            close_run("succeeded", len(rows), removal_error, checkpoint)
        else:
            pulse.halt()
        return rows, "ok"
    finally:
        pulse.halt()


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


def configure_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(line_buffering=True)
        except (OSError, ValueError):
            continue


def main(argv: list[str] | None = None) -> int:
    configure_stdio()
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
    if not dry_run and another_ingestion_is_live(url, key, now):
        return 0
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
    paused = 0
    left = 0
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

    budget_seconds = positive_seconds(os.environ, "GROW_TRACK_INGEST_BUDGET_SECONDS", DEFAULT_BUDGET_SECONDS)
    source_seconds = positive_seconds(os.environ, "GROW_TRACK_SOURCE_TIMEOUT_SECONDS", DEFAULT_SOURCE_SECONDS)
    run_deadline = time.monotonic() + budget_seconds

    def allow_start() -> bool:
        return time.monotonic() + 60 < run_deadline

    def one(source: dict) -> tuple[str, str]:
        label = f"{source.get('provider')}:{source.get('external_key')}"
        source_deadline = min(time.monotonic() + source_seconds, run_deadline)
        _rows, status = sync_source(
            url,
            key,
            source,
            now,
            dry_run,
            pacer_for(source),
            deadlines=(source_deadline, run_deadline),
        )
        return label, status

    for result in run_guarded(pending, one, concurrency, allow_start):
        if result is None:
            left += 1
            continue
        label, status = result
        attempted += 1
        if status == "failed":
            failures += 1
        elif status == "paused":
            paused += 1
        elif resume_id and status == "ok":
            done.add(label)
    if resume_id:
        progress_path.write_text(json.dumps({"run_id": resume_id, "done": sorted(done)}), encoding="utf-8")
    print(
        f"summary attempted={attempted} failed={failures} paused={paused} left={left} concurrency={concurrency}",
        flush=True,
    )
    if left:
        print(f"budget-stop left={left}", flush=True)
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
