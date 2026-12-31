"""Match stored opportunities to one official provider listing per board.

A listing is authoritative only when the provider response is complete.
Absence from a truncated or failed response does not close a vacancy.
HTTP 200 by itself is not evidence that a vacancy is open.
"""

from __future__ import annotations

import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from ingest.health import classify_health, unchanged_health
from ingest.providers import LEVER_PAGE, SMART_PAGE

PROVIDERS = ("greenhouse", "lever", "ashby", "smartrecruiters")
_EXTERNAL = re.compile(
    r"^(greenhouse|lever|ashby|smartrecruiters):([A-Za-z0-9][A-Za-z0-9_-]{0,79}):([A-Za-z0-9][A-Za-z0-9_-]{0,79})$"
)
HOSTS = {
    "greenhouse": "boards-api.greenhouse.io",
    "lever": "api.lever.co",
    "ashby": "api.ashbyhq.com",
    "smartrecruiters": "api.smartrecruiters.com",
}
INTERVALS = {
    "boards-api.greenhouse.io": 0.25,
    "api.lever.co": 0.35,
    "api.ashbyhq.com": 0.4,
    "api.smartrecruiters.com": 0.5,
}
MAX_LIST_BYTES = 25_000_000
HEALTH_PATCH_KEYS = {
    "availability_state",
    "link_health",
    "health_checked_at",
    "health_method",
    "health_confidence",
    "health_evidence",
    "health_failure",
    "health_http_status",
    "health_final_url",
    "health_etag",
    "last_verified_at",
    "listing_status",
    "is_stale",
}


@dataclass
class Listing:
    posting_id: str
    url: str


@dataclass
class BoardIndex:
    provider: str
    token: str
    complete: bool
    listings: dict[str, Listing] = field(default_factory=dict)
    error: str | None = None


def parse_external_id(value: str) -> tuple[str, str, str] | None:
    match = _EXTERNAL.fullmatch(value or "")
    if not match:
        return None
    provider, token, posting = match.group(1), match.group(2), match.group(3)
    if provider == "greenhouse" and not posting.isdigit():
        return None
    return provider, token, posting


def select_unchecked_first(rows: list[dict], limit: int) -> list[dict]:
    """Unchecked rows first. Already checked rows never jump ahead, including saved ones."""
    ordered = sorted(rows, key=lambda row: (row.get("health_checked_at") is not None, row.get("health_checked_at") or "", str(row.get("id") or "")))
    return ordered[: max(0, limit)]


def page_after(rows: list[dict], cursor: str | None, page_size: int) -> list[dict]:
    """Stable id cursor over unchecked rows. Pages do not overlap."""
    ordered = sorted((row for row in rows if not row.get("health_checked_at")), key=lambda row: str(row.get("id") or ""))
    if cursor:
        ordered = [row for row in ordered if str(row.get("id") or "") > cursor]
    return ordered[: max(0, page_size)]


def resume_pending(rows: list[dict], done_ids: set[str], limit: int) -> list[dict]:
    pending = [
        row
        for row in select_unchecked_first(rows, limit=max(len(rows), limit))
        if str(row.get("id") or "") not in done_ids and not row.get("health_checked_at")
    ]
    return pending[:limit]


def duplicate_external_ids(rows: list[dict]) -> set[str]:
    counts: dict[str, int] = {}
    for row in rows:
        external = row.get("external_id") or ""
        if external:
            counts[external] = counts.get(external, 0) + 1
    return {external for external, count in counts.items() if count > 1}


def group_boards(rows: list[dict]) -> tuple[dict[tuple[str, str], list[dict]], list[dict]]:
    groups: dict[tuple[str, str], list[dict]] = {}
    unmapped: list[dict] = []
    for row in rows:
        parsed = parse_external_id(row.get("external_id") or "")
        if not parsed:
            unmapped.append(row)
            continue
        groups.setdefault((parsed[0], parsed[1]), []).append(row)
    return groups, unmapped


def _norm(url: str) -> str:
    parsed = urllib.parse.urlparse((url or "").strip())
    host = (parsed.hostname or "").lower()
    path = parsed.path.rstrip("/").lower()
    return f"{host}{path}"


def _id_in_url(posting_id: str, url: str) -> bool:
    parsed = urllib.parse.urlparse(url or "")
    parts = [part for part in parsed.path.split("/") if part]
    values = [item for group in urllib.parse.parse_qs(parsed.query).values() for item in group]
    if posting_id in parts or posting_id in values:
        return True
    # SmartRecruiters public URLs append a title slug after the requisition id.
    if len(posting_id) >= 8:
        return any(part.startswith(posting_id + "-") or part.startswith(posting_id + "_") for part in parts)
    return False


def urls_identify(posting_id: str, canonical: str, apply_url: str, official_url: str) -> bool:
    stored = [item for item in (apply_url or "", official_url or "") if item]
    if not posting_id or not stored:
        return False
    if canonical and any(_norm(item) == _norm(canonical) for item in stored):
        return True
    return any(_id_in_url(posting_id, item) for item in stored)


def _manual(evidence: str, failure: str, final_url: str | None = None) -> dict:
    return {
        "result": {
            "availability": "requires_manual",
            "linkHealth": "requires_verification",
            "confidence": "low",
            "evidence": evidence,
            "failure": failure,
            "hideFromActiveFeed": False,
        },
        "fetched": {"httpStatus": None, "finalUrl": final_url, "etag": None, "method": "provider_api"},
        "method": "provider_api",
    }


def decide_job(job: dict, index: BoardIndex | None, now_ms: int) -> dict | None:
    """Return a check payload, or None when the row must stay unchecked.

    None is used for a failed or incomplete board when the posting was not
    positively listed. Those rows are retried on a later run.
    """
    external_id = job.get("external_id") or ""
    if external_id.startswith("official:"):
        # A programme id is not an ATS requisition. Leaving it unchecked avoids
        # marking the row closed or open from a missing board list.
        return None
    parsed = parse_external_id(external_id)
    if not parsed:
        return _manual(
            "This row has no provider requisition id, so it was not marked open or closed.",
            "missing_external_id",
        )
    if index is None:
        return None
    _provider, _token, posting = parsed
    listing = index.listings.get(posting)
    if listing is None:
        if not index.complete:
            return None
        return _manual(
            "The official provider listing was read completely and does not include this posting. That is not treated as a closed vacancy.",
            "provider_missing",
        )
    if not urls_identify(posting, listing.url, job.get("apply_url") or "", job.get("official_source_url") or ""):
        return _manual(
            "The provider lists this requisition, but the stored application URL does not match the canonical listing.",
            "conflicting_evidence",
            listing.url or None,
        )
    result = classify_health(
        {
            "httpStatus": None,
            "timedOut": False,
            "networkError": False,
            "captcha": False,
            "redirect": "none",
            "bodyText": "",
            "providerActive": True,
            "deadline": job.get("application_deadline"),
            "now": now_ms,
            "previousAvailability": job.get("availability_state"),
        }
    )
    return {
        "result": result,
        "fetched": {"httpStatus": None, "finalUrl": listing.url or None, "etag": None, "method": "provider_api"},
        "method": "provider_api",
    }


def health_patch(job: dict, checked: dict, now_iso: str) -> tuple[dict, dict]:
    """Health columns only. Application status is never copied into the patch."""
    result = dict(checked["result"])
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
    return result, patch


def _listings_from_items(items: list, id_key: str, url_keys: tuple[str, ...]) -> dict[str, Listing]:
    listings: dict[str, Listing] = {}
    for item in items:
        if not isinstance(item, dict) or item.get(id_key) is None:
            continue
        posting_id = str(item.get(id_key))
        if not posting_id:
            continue
        url = ""
        for key in url_keys:
            value = item.get(key)
            if isinstance(value, str) and value:
                url = value
                break
        listings[posting_id] = Listing(posting_id, url)
    return listings


def load_greenhouse(fetch, token: str) -> BoardIndex:
    url = f"https://boards-api.greenhouse.io/v1/boards/{urllib.parse.quote(token, safe='')}/jobs"
    status, body, truncated = fetch(url)
    if status == 304:
        return BoardIndex("greenhouse", token, False, error="not_modified")
    if status != 200 or truncated:
        return BoardIndex("greenhouse", token, False, error=f"http_{status}" if not truncated else "truncated")
    try:
        payload = json.loads(body or "")
    except json.JSONDecodeError:
        return BoardIndex("greenhouse", token, False, error="invalid_json")
    jobs = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(jobs, list):
        return BoardIndex("greenhouse", token, False, error="invalid_json")
    return BoardIndex("greenhouse", token, True, _listings_from_items(jobs, "id", ("absolute_url",)))


def load_ashby(fetch, token: str) -> BoardIndex:
    url = f"https://api.ashbyhq.com/posting-api/job-board/{urllib.parse.quote(token, safe='')}"
    status, body, truncated = fetch(url)
    if status == 304:
        return BoardIndex("ashby", token, False, error="not_modified")
    if status != 200 or truncated:
        return BoardIndex("ashby", token, False, error=f"http_{status}" if not truncated else "truncated")
    try:
        payload = json.loads(body or "")
    except json.JSONDecodeError:
        return BoardIndex("ashby", token, False, error="invalid_json")
    jobs = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(jobs, list):
        return BoardIndex("ashby", token, False, error="invalid_json")
    return BoardIndex("ashby", token, True, _listings_from_items(jobs, "id", ("jobUrl", "applyUrl")))


def load_lever(fetch, token: str, page_size: int = LEVER_PAGE, max_pages: int = 40) -> BoardIndex:
    listings: dict[str, Listing] = {}
    complete = True
    skip = 0
    quoted = urllib.parse.quote(token, safe="")
    for _ in range(max_pages):
        url = f"https://api.lever.co/v0/postings/{quoted}?mode=json&limit={page_size}&skip={skip}"
        status, body, truncated = fetch(url)
        if status == 304 and not listings:
            return BoardIndex("lever", token, False, error="not_modified")
        if status != 200 or truncated:
            complete = False
            break
        try:
            payload = json.loads(body or "")
        except json.JSONDecodeError:
            complete = False
            break
        if not isinstance(payload, list):
            complete = False
            break
        fresh = _listings_from_items(payload, "id", ("hostedUrl", "applyUrl"))
        new = 0
        for posting_id, listing in fresh.items():
            if posting_id not in listings:
                listings[posting_id] = listing
                new += 1
        if len(payload) < page_size or new == 0:
            break
        skip += page_size
    else:
        complete = False
    return BoardIndex("lever", token, complete, listings, None if complete or listings else "incomplete")


def load_smartrecruiters(fetch, token: str, page_size: int = SMART_PAGE, max_pages: int = 30) -> BoardIndex:
    listings: dict[str, Listing] = {}
    complete = True
    total = None
    offset = 0
    quoted = urllib.parse.quote(token, safe="")
    for _ in range(max_pages):
        url = f"https://api.smartrecruiters.com/v1/companies/{quoted}/postings?limit={page_size}&offset={offset}&destination=PUBLIC"
        status, body, truncated = fetch(url)
        if status == 304 and not listings:
            return BoardIndex("smartrecruiters", token, False, error="not_modified")
        if status != 200 or truncated:
            complete = False
            break
        try:
            payload = json.loads(body or "")
        except json.JSONDecodeError:
            complete = False
            break
        if not isinstance(payload, dict):
            complete = False
            break
        if total is None:
            total = payload.get("totalFound")
        content = payload.get("content") if isinstance(payload.get("content"), list) else []
        fresh = _listings_from_items(content, "id", ("ref", "postingUrl"))
        new = 0
        for posting_id, listing in fresh.items():
            if posting_id not in listings:
                listings[posting_id] = listing
                new += 1
        if not content or new == 0:
            break
        offset += page_size
        if isinstance(total, int) and offset >= total:
            break
    else:
        complete = False
    if not isinstance(total, int) or len(listings) < total:
        complete = False
    return BoardIndex("smartrecruiters", token, complete, listings, None if complete or listings else "incomplete")


def load_board(provider: str, token: str, fetch) -> BoardIndex:
    if provider == "greenhouse":
        return load_greenhouse(fetch, token)
    if provider == "lever":
        return load_lever(fetch, token)
    if provider == "ashby":
        return load_ashby(fetch, token)
    if provider == "smartrecruiters":
        return load_smartrecruiters(fetch, token)
    return BoardIndex(provider, token, False, error="unsupported")


def fetch_with_retry(fetch, url: str, attempts: int = 4, sleep=time.sleep) -> tuple[int | None, str, bool]:
    delay = 0.5
    last: tuple[int | None, str, bool] = (None, "", True)
    for attempt in range(attempts):
        try:
            status, body, truncated = fetch(url)
        except (TimeoutError, OSError, urllib.error.URLError):
            status, body, truncated = None, "", True
        last = (status, body, truncated)
        if status == 200 and not truncated:
            return last
        if status is not None and status != 429 and status < 500:
            return last
        if attempt + 1 < attempts:
            sleep(delay)
            delay *= 2
    return last


def provider_headers(etag: str | None = None) -> dict[str, str]:
    headers = {"User-Agent": "GrowTrackHealthCheck/1.0", "Accept": "application/json"}
    if etag:
        headers["If-None-Match"] = etag
    return headers


def checked_from_index(job: dict, index: BoardIndex | None, now_ms: int) -> dict | None:
    """A 304 keeps the previous availability. An incomplete board does not close the row."""
    if index is not None and index.error == "not_modified":
        return {
            "result": unchanged_health(job.get("availability_state")),
            "fetched": {
                "httpStatus": 304,
                "finalUrl": None,
                "etag": job.get("health_etag"),
                "method": "provider_api",
            },
            "method": "provider_api",
        }
    return decide_job(job, index, now_ms)


VERIFICATION_TIERS = ("approaching", "stale", "india", "research", "bookmarked", "unchecked")
VERIFICATION_WEIGHTS = {
    "approaching": 30,
    "stale": 25,
    "india": 15,
    "research": 10,
    "bookmarked": 10,
    "unchecked": 10,
}


def verification_quotas(limit: int) -> dict[str, int]:
    """Give every tier a reserved slot once the limit can cover them, then split by weight."""
    names = list(VERIFICATION_TIERS)
    slots = {name: 0 for name in names}
    if limit <= 0:
        return slots
    if limit < len(names):
        for name in names[:limit]:
            slots[name] = 1
        return slots
    for name in names:
        slots[name] = 1
    remaining = limit - len(names)
    weight_total = sum(VERIFICATION_WEIGHTS[name] for name in names)
    raw = {name: remaining * VERIFICATION_WEIGHTS[name] / weight_total for name in names}
    whole = {name: int(raw[name]) for name in names}
    for name in names:
        slots[name] += whole[name]
    leftover = limit - sum(slots.values())
    order = sorted(names, key=lambda name: (-(raw[name] - whole[name]), names.index(name)))
    for name in order:
        if leftover <= 0:
            break
        slots[name] += 1
        leftover -= 1
    return slots


def daily_verification_need(catalog: int, window_days: int = 7, runs_per_day: int = 2, per_run: int = 2000) -> dict:
    """Rows that must be rechecked inside the freshness window, against the scheduled capacity."""
    safe_catalog = max(0, catalog)
    safe_window = max(1, window_days)
    required = (safe_catalog + safe_window - 1) // safe_window
    capacity = max(0, runs_per_day) * max(0, per_run)
    return {
        "catalog": safe_catalog,
        "window_days": safe_window,
        "required_per_day": required,
        "capacity_per_day": capacity,
        "fits": capacity >= required,
    }


def bounded_run_limit(seconds_per_row: float, timeout_minutes: int = 45, margin: float = 0.7, cap: int = 2000) -> int:
    if seconds_per_row <= 0:
        return cap
    budget = timeout_minutes * 60 * margin
    return max(1, min(cap, int(budget / seconds_per_row)))


def spread_sample(rows: list[dict], limit: int) -> list[dict]:
    """Round-robin across provider and country so one board cannot take the whole sample."""
    buckets: dict[tuple[str, str], list[dict]] = {}
    for row in rows:
        key = (str(row.get("source_ats") or "unknown"), str(row.get("country") or "unknown"))
        buckets.setdefault(key, []).append(row)
    picked: list[dict] = []
    keys = sorted(buckets)
    while len(picked) < limit and any(buckets.values()):
        for key in keys:
            pending = buckets[key]
            if not pending:
                continue
            picked.append(pending.pop(0))
            if len(picked) >= limit:
                break
    return picked


def provider_fetch(url: str, sleep=time.sleep, opener=None, etag: str | None = None) -> tuple[int | None, str, bool]:
    """GET one allowlisted provider URL. Truncation and transport errors stay incomplete."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or host not in INTERVALS:
        return None, "", True

    def once(target: str) -> tuple[int | None, str, bool]:
        interval = INTERVALS[host]
        with provider_fetch.gate:
            wait = provider_fetch.next_ok.get(host, 0) - time.monotonic()
            provider_fetch.next_ok[host] = max(provider_fetch.next_ok.get(host, 0), time.monotonic()) + interval
        if wait > 0:
            sleep(wait)
        request = urllib.request.Request(target, headers=provider_headers(etag))
        open_fn = opener or urllib.request.urlopen
        try:
            with open_fn(request, timeout=45) as response:
                final = urllib.parse.urlparse(response.geturl()).hostname or ""
                if final.lower() not in INTERVALS:
                    return None, "", True
                raw = response.read(MAX_LIST_BYTES + 1)
                truncated = len(raw) > MAX_LIST_BYTES
                return response.status, raw[:MAX_LIST_BYTES].decode("utf-8", "replace"), truncated
        except urllib.error.HTTPError as error:
            raw = error.read(MAX_LIST_BYTES + 1)
            truncated = len(raw) > MAX_LIST_BYTES
            return error.code, raw[:MAX_LIST_BYTES].decode("utf-8", "replace"), truncated
        except (TimeoutError, OSError, urllib.error.URLError):
            return None, "", True

    return fetch_with_retry(once, url, sleep=sleep)


provider_fetch.gate = threading.Lock()
provider_fetch.next_ok = {}


def load_checkpoint(path: Path) -> dict:
    if not path.exists():
        return {"cursor": None, "deferred": {}}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"cursor": None, "deferred": {}}
    if not isinstance(payload, dict):
        return {"cursor": None, "deferred": {}}
    deferred = payload.get("deferred") if isinstance(payload.get("deferred"), dict) else {}
    cursor = payload.get("cursor") if isinstance(payload.get("cursor"), str) else None
    tier = payload.get("tier") if isinstance(payload.get("tier"), str) else None
    return {"cursor": cursor, "deferred": deferred, "tier": tier}


def save_checkpoint(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, sort_keys=True), encoding="utf-8")
    temporary.replace(path)


def resume_scan_cursor(checkpoint: dict, now: datetime) -> str | None:
    """Keep scanning forward while a board is still in its retry window.

    When every deferred board is ready, start again at the unchecked front
    so those boards are not skipped forever.
    """
    deferred = checkpoint.get("deferred") or {}
    cooling = False
    for stamp in deferred.values():
        if not isinstance(stamp, str):
            continue
        try:
            when = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        except ValueError:
            continue
        if when > now:
            cooling = True
            break
    if cooling:
        cursor = checkpoint.get("cursor")
        return cursor if isinstance(cursor, str) and cursor else None
    return None
