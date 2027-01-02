"""Source registry for permitted public career boards.

Ordinary users cannot edit sources. This module is only used by the
service-role ingester and scripts/manage_sources.py.
"""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

SLUG = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$")
USER_AGENT = "GrowTrack/1.0 (+local ingest)"
OVERLAP = timedelta(hours=2)

BOARD_PROVIDERS = {
    "greenhouse", "lever", "ashby", "smartrecruiters", "workable",
    "teamtailor", "recruitee", "personio", "official_page", "jsonld",
}

# Used only when public.sources cannot be read. Tokens that returned HTTP 404
# on 2026-12-15 are omitted so a registry outage does not call dead boards.
# Display labels already used by the stored catalog. These are not funding claims.
COMPANY_TYPES = {
    ("greenhouse", "razorpay"): "High-Growth Startup",
    ("greenhouse", "postman"): "Product Company",
    ("greenhouse", "browserstack"): "Product Company",
    ("greenhouse", "freshworks"): "Product Company",
    ("greenhouse", "stripe"): "Top MNC",
    ("greenhouse", "figma"): "Product Company",
    ("greenhouse", "atlassian"): "Top MNC",
    ("lever", "spotify"): "Top MNC",
    ("lever", "netflix"): "Top MNC",
    ("lever", "palantir"): "Product Company",
    ("ashby", "notion"): "Product Company",
    ("ashby", "ramp"): "High-Growth Startup",
    ("ashby", "linear"): "High-Growth Startup",
    ("ashby", "vercel"): "High-Growth Startup",
}

FALLBACK_BOARDS = [
    ("greenhouse", "stripe", "Stripe", "employer"),
    ("greenhouse", "figma", "Figma", "employer"),
    ("lever", "spotify", "Spotify", "employer"),
    ("lever", "palantir", "Palantir", "employer"),
    ("ashby", "notion", "Notion", "startup"),
    ("ashby", "ramp", "Ramp", "startup"),
    ("ashby", "linear", "Linear", "startup"),
    ("ashby", "vercel", "Vercel", "startup"),
]


def can_enable(terms_review_status: str) -> bool:
    return terms_review_status == "permitted"


def slug_ok(value: str) -> bool:
    return bool(SLUG.fullmatch(value or ""))


def company_type_for(provider: str, external_key: str, organization_type: str | None) -> str:
    known = COMPANY_TYPES.get((provider, external_key))
    if known:
        return known
    if organization_type == "startup":
        return "High-Growth Startup"
    if organization_type == "research_institute":
        return "Research institute"
    if organization_type == "university":
        return "University"
    return "Product Company"


def fallback_sources() -> list[dict]:
    rows = []
    for provider, key, company, organization_type in FALLBACK_BOARDS:
        rows.append(
            {
                "id": None,
                "provider": provider,
                "external_key": key,
                "company": company,
                "company_type": company_type_for(provider, key, organization_type),
                "organization_type": organization_type,
                "organization_id": None,
                "source_type": "job_board_api",
                "consecutive_failures": 0,
                "discovered_count": 0,
                "rate_limit_per_minute": 30,
            }
        )
    return rows


def missing_listing_ids(existing: list[str], listed: list[str], complete: bool) -> list[str]:
    """Ids to mark removed after a full successful board read.

    An empty 200 is not treated as proof that every listing disappeared.
    A partial read does not remove anything.
    """
    if not complete or not listed:
        return []
    seen = set(listed)
    return [item for item in existing if item not in seen]


def canonical_job_url(value: str) -> str:
    """Compare URLs without analytics tracking; preserve job-identifying query keys and original URL."""
    try:
        parsed = urllib.parse.urlsplit(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username:
            return value
        query = [(key, item) for key, item in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
                 if not key.lower().startswith("utm_") and key.lower() not in {"gclid", "fbclid", "gh_src", "lever-source"}]
        fragment = "" if parsed.fragment in {"apply", "description"} else parsed.fragment
        return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc.lower(), parsed.path.rstrip("/") or "/", urllib.parse.urlencode(sorted(query)), fragment))
    except ValueError:
        return value


def dedupe_rows(rows: list[dict]) -> list[dict]:
    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    kept: list[dict] = []
    for row in rows:
        external_id = row.get("external_id") or ""
        apply_url = canonical_job_url(row.get("apply_url") or "")
        if not external_id or external_id in seen_ids or apply_url in seen_urls:
            continue
        seen_ids.add(external_id)
        seen_urls.add(apply_url)
        kept.append(row)
    return kept


def next_health(consecutive_failures: int, ok: bool) -> tuple[int, str]:
    if ok:
        return 0, "ok"
    failures = consecutive_failures + 1
    return failures, "down" if failures >= 5 else "degraded"


def overlap_active(started_at: datetime | None, now: datetime) -> bool:
    if started_at is None:
        return False
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    return now - started_at <= OVERLAP


def source_due(last_successful_at: str | None, polling_interval_hours: int | None, now: datetime) -> bool:
    """True when a source has never succeeded, or its own interval has elapsed."""
    if not isinstance(last_successful_at, str) or not last_successful_at.strip():
        return True
    try:
        parsed = datetime.fromisoformat(last_successful_at.replace("Z", "+00:00"))
    except ValueError:
        return True
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    hours = polling_interval_hours if isinstance(polling_interval_hours, int) and polling_interval_hours > 0 else 4
    return now - parsed >= timedelta(hours=hours)


def source_group(source: dict) -> str:
    """Boards and research programs run on separate schedules and do not double-write."""
    if source.get("provider") == "official_page":
        return "research"
    categories = source.get("categories") or []
    if "student_programs" in categories:
        return "research"
    return "boards"


def parse_source_rows(payload: list[dict]) -> list[dict]:
    sources = []
    for item in payload:
        provider = item.get("provider") or ""
        external_key = item.get("external_key") or ""
        source_type = item.get("source_type") or ""
        if provider == "official_page":
            allowed_type = source_type == "announcement_page"
        else:
            allowed_type = source_type == "job_board_api" and provider in BOARD_PROVIDERS
        if not slug_ok(external_key) or provider not in BOARD_PROVIDERS or not allowed_type:
            continue
        if item.get("terms_review_status") != "permitted" or not item.get("enabled"):
            continue
        org = item.get("organizations") or {}
        if isinstance(org, list):
            org = org[0] if org else {}
        organization_type = org.get("organization_type")
        sources.append(
            {
                "id": item.get("id"),
                "provider": provider,
                "external_key": external_key,
                "company": org.get("name") or item.get("name") or external_key,
                "company_type": company_type_for(provider, external_key, organization_type),
                "organization_type": organization_type,
                "organization_id": item.get("organization_id"),
                "source_type": source_type,
                "source_url": item.get("source_url") or "",
                "categories": item.get("categories") if isinstance(item.get("categories"), list) else [],
                "consecutive_failures": int(item.get("consecutive_failures") or 0),
                "discovered_count": int(item.get("discovered_count") or 0),
                "rate_limit_per_minute": int(item.get("rate_limit_per_minute") or 30),
                "last_successful_at": item.get("last_successful_at") if isinstance(item.get("last_successful_at"), str) else None,
                "polling_interval_hours": item.get("polling_interval_hours") if isinstance(item.get("polling_interval_hours"), int) else 4,
            }
        )
    return sources


class NotModified(Exception):
    pass


def allowed_board_url(url: str) -> bool:
    """Allow documented public board URLs. A lookalike host or path is refused."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    path = parsed.path.rstrip("/") or "/"
    if parsed.scheme != "https" or parsed.username or parsed.password or not host:
        return False
    if host in {
        "boards-api.greenhouse.io",
        "api.lever.co",
        "api.ashbyhq.com",
        "api.smartrecruiters.com",
    }:
        return True
    if host == "apply.workable.com":
        parts = [part for part in path.split("/") if part]
        return len(parts) == 5 and parts[:4] == ["api", "v1", "widget", "accounts"] and slug_ok(parts[4])
    slug = host.split(".")[0]
    if host.endswith(".teamtailor.com") and host.count(".") == 2 and slug_ok(slug):
        return path == "/jobs.rss"
    if host.endswith(".recruitee.com") and host.count(".") == 2 and slug_ok(slug):
        return path == "/api/offers"
    if host.endswith(".jobs.personio.de") and host.count(".") == 3 and slug_ok(slug):
        return path == "/xml"
    return False


def http_get(url: str, etag: str | None, timeout: int) -> tuple[str, str | None]:
    parsed = urllib.parse.urlparse(url)
    if not allowed_board_url(url):
        raise ValueError("refusing unexpected board host")
    xml = parsed.path.endswith(".rss") or parsed.path.rstrip("/").endswith("/xml")
    headers = {"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/xml, text/xml" if xml else "application/json"}
    if etag:
        headers["If-None-Match"] = etag
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
            return body, response.headers.get("ETag")
    except urllib.error.HTTPError as error:
        if error.code == 304:
            raise NotModified from None
        raise


def retryable_status(code: int) -> bool:
    """Bounded retries for rate limits and transient gateway failures. Other 4xx stop."""
    return code in {408, 429, 500, 502, 503, 504}


def rest_json(
    url: str,
    key: str,
    method: str,
    path: str,
    payload: object | None = None,
    timeout: int = 60,
    prefer: str = "return=representation",
) -> tuple[int, object]:
    endpoint = url.rstrip("/") + path
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    delay = 1.0
    for attempt in range(3):
        request = urllib.request.Request(
            endpoint,
            data=data,
            method=method,
            headers={
                "apikey": key,
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Prefer": prefer,
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read().decode("utf-8", "replace")
                return response.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            try:
                detail = error.read().decode("utf-8", "replace")
            finally:
                error.close()
            if retryable_status(error.code) and attempt < 2:
                time.sleep(delay)
                delay = min(delay * 2, 8)
                continue
            message = detail[:300]
            try:
                parsed = json.loads(detail)
                if isinstance(parsed, dict) and isinstance(parsed.get("message"), str):
                    message = parsed["message"][:300]
            except json.JSONDecodeError:
                found = re.search(r'"message"\s*:\s*"([^"]+)"', detail)
                if found:
                    message = found.group(1)[:300]
            raise RuntimeError(f"{method} {path.split('?')[0]} failed ({error.code}): {message}") from None
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 2:
                raise
            time.sleep(delay)
            delay = min(delay * 2, 8)
    raise RuntimeError(f"{method} {path.split('?')[0]} failed (transport)")
