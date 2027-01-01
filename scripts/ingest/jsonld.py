"""Schema.org JobPosting on an employer's own page or JSON feed.

One document is one employer. A posting whose organization name does not match
is skipped, not registered as another employer. Aggregator hosts are refused.
"""

from __future__ import annotations

import hashlib
import json
import re
import urllib.parse
from datetime import datetime

from ingest.budget import SourceBudgetExceeded
from ingest.discover import names_match
from ingest.source_policy import aggregator_block

_SCRIPT = re.compile(
    r"<script[^>]*type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>",
    re.I | re.S,
)
_ATS_HOSTS = (
    "boards.greenhouse.io",
    "job-boards.greenhouse.io",
    "jobs.lever.co",
    "jobs.ashbyhq.com",
    "jobs.smartrecruiters.com",
    "apply.workable.com",
)
_PAGE_CAP = 4


def _registrable(host: str) -> str:
    labels = [part for part in host.lower().rstrip(".").split(".") if part]
    if len(labels) >= 2:
        return ".".join(labels[-2:])
    return host.lower()


def _apply_allowed(apply_host: str, page_host: str) -> bool:
    host = apply_host.lower().rstrip(".")
    if aggregator_block(f"https://{host}/"):
        return False
    if any(host == suffix or host.endswith("." + suffix) for suffix in _ATS_HOSTS):
        return True
    return bool(page_host) and _registrable(host) == _registrable(page_host)


def _walk(node: object, found: list[dict]) -> None:
    if isinstance(node, list):
        for item in node:
            _walk(item, found)
        return
    if not isinstance(node, dict):
        return
    kind = node.get("@type")
    kinds = kind if isinstance(kind, list) else [kind]
    if any(str(item).lower() == "jobposting" for item in kinds):
        found.append(node)
    for value in node.values():
        if isinstance(value, (dict, list)):
            _walk(value, found)


def _next_url(document: str, page_url: str) -> str | None:
    page = urllib.parse.urlparse(page_url)
    if not page.hostname:
        return None
    candidate = None
    stripped = document.lstrip()
    if stripped.startswith("{") or stripped.startswith("["):
        try:
            payload = json.loads(document)
        except json.JSONDecodeError:
            return None
        if isinstance(payload, dict) and isinstance(payload.get("next"), str):
            candidate = payload["next"]
    else:
        match = re.search(r"<link[^>]+rel=[\"']next[\"'][^>]*>", document, re.I)
        if match:
            href = re.search(r"href=[\"']([^\"']+)[\"']", match.group(0), re.I)
            candidate = href.group(1) if href else None
    if not candidate:
        return None
    joined = urllib.parse.urljoin(page_url, candidate)
    target = urllib.parse.urlparse(joined)
    if target.scheme != "https" or (target.hostname or "").lower() != page.hostname.lower():
        return None
    return joined


def job_postings(document: str, page_url: str, company: str, now: datetime, source: dict | None = None) -> tuple[list[dict], list[str], bool]:
    """Return rows, ids, and whether every JSON block parsed."""
    from ingest.providers import build_row, parse_time, secure_apply_url

    if aggregator_block(page_url):
        return [], [], False
    source = source or {}
    complete = True
    nodes: list[dict] = []
    text = document or ""
    stripped = text.lstrip()
    if stripped.startswith("{") or stripped.startswith("["):
        try:
            _walk(json.loads(text), nodes)
        except json.JSONDecodeError:
            return [], [], False
    else:
        blocks = list(_SCRIPT.finditer(text))
        if not blocks and "JobPosting" in text:
            complete = False
        for match in blocks:
            try:
                _walk(json.loads(match.group(1)), nodes)
            except json.JSONDecodeError:
                complete = False
    page_host = urllib.parse.urlparse(page_url).hostname or ""
    rows: list[dict] = []
    ids: list[str] = []
    key = source.get("external_key") or "page"
    for item in nodes:
        org = item.get("hiringOrganization")
        name = org.get("name") if isinstance(org, dict) else None
        if not isinstance(name, str) or not names_match(company, name):
            continue
        apply = item.get("url") if isinstance(item.get("url"), str) else ""
        apply = secure_apply_url(apply)
        apply_host = urllib.parse.urlparse(apply).hostname or ""
        if not apply.startswith("https://") or not _apply_allowed(apply_host, page_host):
            continue
        published = parse_time(item.get("datePosted") if isinstance(item.get("datePosted"), str) else None)
        identifier = item.get("identifier")
        if isinstance(identifier, dict) and identifier.get("value"):
            token = str(identifier["value"])
        elif isinstance(identifier, str) and identifier.strip():
            token = identifier.strip()
        else:
            token = hashlib.sha256(apply.encode()).hexdigest()[:16]
        external_id = f"jsonld:{key}:{token}"[:180]
        location = item.get("jobLocation")
        locality = ""
        country_name = None
        if isinstance(location, dict):
            address = location.get("address") if isinstance(location.get("address"), dict) else location
            if isinstance(address, dict):
                locality = address.get("addressLocality") if isinstance(address.get("addressLocality"), str) else ""
                country_name = address.get("addressCountry") if isinstance(address.get("addressCountry"), str) else None
        elif isinstance(location, str):
            locality = location
        description = item.get("description") if isinstance(item.get("description"), str) else ""
        row = build_row(
            external_id=external_id,
            company=company,
            title=item.get("title") if isinstance(item.get("title"), str) else "",
            location=locality,
            apply_url=apply,
            provider="jsonld",
            portal="Employer JobPosting",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=description,
            posted=published,
            published=published,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            country_name=country_name,
            locality=locality or None,
        )
        ids.append(external_id)
        if row:
            if published is None:
                provenance = dict(row.get("field_provenance") or {})
                provenance["published_at"] = "absent"
                row["field_provenance"] = provenance
            rows.append(row)
    return rows, ids, complete


def job_posting_pages(fetch, source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    """Follow at most three same-host next links. A failed page does not close listings."""
    page_url = source.get("source_url") or ""
    company = source.get("company") or ""
    rows: list[dict] = []
    ids: list[str] = []
    seen: set[str] = set()
    complete = True
    current = page_url
    for _ in range(_PAGE_CAP):
        if not current or current in seen:
            break
        seen.add(current)
        try:
            body = fetch(current)
        except (OSError, ValueError, TimeoutError, RuntimeError, SourceBudgetExceeded):
            source["fetched_resume_url"] = current
            return rows, ids, False
        page_rows, page_ids, page_complete = job_postings(body, current, company, now, source)
        rows.extend(page_rows)
        ids.extend(page_ids)
        if not page_complete:
            source["fetched_resume_url"] = current
            return rows, ids, False
        nxt = _next_url(body or "", current)
        if not nxt:
            source["clear_resume_url"] = True
            return rows, ids, complete
        current = nxt
    else:
        complete = False
    return rows, ids, complete
