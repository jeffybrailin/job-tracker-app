"""Public job-board adapters. A failure in one board does not stop the others.

Greenhouse, Lever, and Ashby each expose a keyless public list. SmartRecruiters
exposes a keyless list only when destination=PUBLIC. Internal postings need
OAuth and are never requested.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Callable

from ingest.public_feeds import public_feed_kind
from ingest.registry import slug_ok

from ingest.budget import SourceBudgetExceeded
from ingest.normalize import (
    classify_location,
    fingerprint,
    india_eligibility,
    infer_experience,
    infer_role,
    infer_type,
    plain_text,
)
from ingest.research import annotate_listing, student_program

TIMEOUT = 60
ALLOWED_HOSTS = {
    "greenhouse": "boards-api.greenhouse.io",
    "lever": "api.lever.co",
    "ashby": "api.ashbyhq.com",
    "smartrecruiters": "api.smartrecruiters.com",
    "workable": "apply.workable.com",
}
LEVER_PAGE = 100
SMART_PAGE = 100


def secure_apply_url(url: str) -> str:
    """Use HTTPS for a public hostname. Leave private and already-HTTPS URLs unchanged."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "http" or not host or "." not in host:
        return url
    if host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        return url
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return urllib.parse.urlunparse(parsed._replace(scheme="https"))
    return url


def parse_time(value: str | None) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    text = value.strip().replace("Z", "+00:00")
    for candidate in (text, text[:19]):
        try:
            parsed = datetime.fromisoformat(candidate)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            return parsed.astimezone(timezone.utc)
        except ValueError:
            continue
    return None


def joined_names(items: object) -> str | None:
    if isinstance(items, str):
        text = items.strip()
        return text[:120] or None
    if isinstance(items, dict):
        items = [items]
    if not isinstance(items, list):
        return None
    names: list[str] = []
    for item in items:
        label = None
        if isinstance(item, str):
            label = item.strip()
        elif isinstance(item, dict):
            raw = item.get("name") or item.get("label")
            if isinstance(raw, str):
                label = raw.strip()
        if label and label not in names:
            names.append(label)
    if not names:
        return None
    return ", ".join(names)[:120]


def build_row(
    *,
    external_id: str,
    company: str,
    title: str,
    location: str,
    apply_url: str,
    provider: str,
    portal: str,
    company_type: str,
    organization_type: str | None,
    description: str,
    posted: datetime | None,
    published: datetime | None,
    now: datetime,
    source_id: str | None,
    organization_id: str | None,
    workplace: str | None = None,
    country_code: str | None = None,
    country_name: str | None = None,
    locality: str | None = None,
    region: str | None = None,
    department: str | None = None,
    employment_type: str | None = None,
    compensation: dict | None = None,
    deadline: datetime | None = None,
    keep_listed: bool = True,
) -> dict | None:
    facts = classify_location(
        location,
        workplace=workplace,
        country_code=country_code,
        country_name=country_name,
        locality=locality,
        region=region,
    )
    if not facts["keep"] or not apply_url.startswith("https://"):
        return None
    posted_at = posted or published or now
    snippet = plain_text(description or title)
    experience = infer_experience(title, snippet)
    age_days = (now - posted_at).days
    provenance = {
        "location": "provider_location",
        "published_at": "provider" if published else "absent",
        "location_class": facts.get("location_class"),
    }
    if department:
        provenance["department"] = department
    if employment_type:
        provenance["employment_type"] = employment_type
    row = {
        "external_id": external_id,
        "company": company,
        "title": (title or "Untitled role").strip()[:180],
        "location": (location or facts["city"]).strip()[:180],
        "apply_url": apply_url,
        "source_ats": provider,
        "description_snippet": snippet,
        "posted_at": posted_at.isoformat(),
        "is_stale": False if keep_listed else age_days > 30,
        "role_category": infer_role(title, snippet),
        "experience_band": experience,
        "city": facts["city"],
        "company_type": company_type,
        "source_portal": portal,
        "freshness_status": freshness(posted_at, now),
        "opportunity_type": infer_type(title, employment_type),
        "country": facts["country"],
        "work_arrangement": facts["work_arrangement"],
        "remote_eligibility": facts["remote_eligibility"],
        "official_source_url": apply_url,
        "listing_status": "open" if keep_listed or age_days <= 30 else "expired",
        "verification_status": "verified_source",
        "content_fingerprint": fingerprint(company, title, facts["city"], None),
        "last_verified_at": now.isoformat(),
        "field_provenance": provenance,
    }
    eligibility = india_eligibility(f"{title} {snippet}")
    if eligibility:
        row["eligibility_for_india"] = eligibility
    if experience != "Not stated":
        row["experience_level"] = experience
    if published:
        row["published_at"] = published.isoformat()
    if deadline:
        row["application_deadline"] = deadline.isoformat()
    if region and region.strip():
        row["region"] = region.strip()[:80]
    if compensation:
        if "min" in compensation:
            row["stipend_min"] = compensation["min"]
        if "max" in compensation:
            row["stipend_max"] = compensation["max"]
        if compensation.get("currency"):
            row["compensation_currency"] = compensation["currency"]
        if compensation.get("type"):
            row["compensation_type"] = compensation["type"]
        if compensation.get("period"):
            row["compensation_period"] = compensation["period"]
    if source_id:
        row["source_id"] = source_id
    if organization_id:
        row["organization_id"] = organization_id
    if organization_type:
        row["organization_type"] = organization_type
    return row


def freshness(posted: datetime, now: datetime) -> str:
    age = now - posted
    if age.total_seconds() <= 86400:
        return "New (<24h)"
    if age.days <= 7:
        return "Fresh (<7d)"
    if age.days <= 30:
        return "Aging (7-30d)"
    return "Stale (>30d)"


def greenhouse_pay(item: dict) -> dict | None:
    ranges = item.get("pay_input_ranges") or []
    if not isinstance(ranges, list):
        return None
    for entry in ranges:
        if not isinstance(entry, dict):
            continue
        result: dict = {}
        minimum = entry.get("min_cents")
        maximum = entry.get("max_cents")
        if isinstance(minimum, (int, float)) and minimum > 0:
            result["min"] = round(minimum / 100, 2)
        if isinstance(maximum, (int, float)) and maximum > 0:
            result["max"] = round(maximum / 100, 2)
        if not result:
            continue
        currency = entry.get("currency_type")
        if isinstance(currency, str) and currency.strip():
            result["currency"] = currency.strip()[:12]
        label = entry.get("title")
        if isinstance(label, str) and label.strip():
            result["type"] = label.strip()[:80]
        return result
    return None


def title_in_scope(source: dict, title: str) -> bool:
    # New IT-focus sources do not download details of irrelevant occupations.
    # Existing sources and application records remain untouched.
    return "it_focus" not in (source.get("categories") or []) or infer_role(title, "") != "Not stated"


def greenhouse_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    token = source["external_key"]
    payload = json.loads(fetch(list_url(source)))
    jobs = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(jobs, list):
        return [], [], False
    rows = []
    ids = []
    for item in jobs:
        if not isinstance(item, dict) or item.get("id") is None:
            continue
        external_id = f"greenhouse:{token}:{item.get('id')}"
        ids.append(external_id)
        if not title_in_scope(source, item.get("title") or ""):
            continue
        location = item.get("location") if isinstance(item.get("location"), dict) else {}
        updated = parse_time(item.get("updated_at"))
        published = parse_time(item.get("first_published"))
        row = build_row(
            external_id=external_id,
            company=source["company"],
            title=item.get("title") or "",
            location=(location or {}).get("name") or "",
            apply_url=secure_apply_url(item.get("absolute_url") or ""),
            provider="greenhouse",
            portal="Greenhouse ATS",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=item.get("content") or "",
            posted=updated,
            published=published,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            department=joined_names(item.get("departments")),
            compensation=greenhouse_pay(item),
            deadline=parse_time(item.get("application_deadline")) if isinstance(item.get("application_deadline"), str) else None,
        )
        if row:
            rows.append(row)
    return rows, ids, True


def lever_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    token = source["external_key"]
    items: list[dict] = []
    seen: set[str] = set()
    complete = True
    start = source.get("resume_offset")
    skip = start if isinstance(start, int) and start > 0 else 0
    failed_at = None
    for _ in range(40):
        url = f"https://api.lever.co/v0/postings/{token}?mode=json&limit={LEVER_PAGE}&skip={skip}"
        try:
            payload = json.loads(fetch(url))
        except (json.JSONDecodeError, OSError, ValueError, TimeoutError, RuntimeError, SourceBudgetExceeded):
            failed_at = skip
            complete = False
            break
        if not isinstance(payload, list):
            failed_at = skip
            complete = False
            break
        fresh = [item for item in payload if isinstance(item, dict) and str(item.get("id") or "") not in seen]
        for item in fresh:
            seen.add(str(item.get("id")))
            items.append(item)
        if len(payload) < LEVER_PAGE or not fresh:
            break
        skip += LEVER_PAGE
    else:
        complete = False
    if failed_at is not None:
        # The failed page is not durable until its earlier rows are stored.
        source["fetched_resume_offset"] = failed_at
    else:
        source["clear_resume_offset"] = True
        if skip > 0 and start:
            # The tail was read. The next sync starts over so removals need a full list.
            complete = False
    rows = []
    ids = []
    for item in items:
        external_id = f"lever:{token}:{item.get('id')}"
        ids.append(external_id)
        if not title_in_scope(source, item.get("text") or ""):
            continue
        categories = item.get("categories") if isinstance(item.get("categories"), dict) else {}
        created = item.get("createdAt")
        published = datetime.fromtimestamp(created / 1000, tz=timezone.utc) if isinstance(created, (int, float)) else None
        country = item.get("country") if isinstance(item.get("country"), str) else None
        row = build_row(
            external_id=external_id,
            company=source["company"],
            title=item.get("text") or "",
            location=categories.get("location") or "",
            apply_url=item.get("hostedUrl") or item.get("applyUrl") or "",
            provider="lever",
            portal="Lever ATS",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=item.get("descriptionPlain") or "",
            posted=published,
            published=published,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            workplace=item.get("workplaceType") if isinstance(item.get("workplaceType"), str) else None,
            country_code=country,
            department=joined_names(categories.get("team")),
            employment_type=categories.get("commitment") if isinstance(categories.get("commitment"), str) else None,
        )
        if row:
            rows.append(row)
    return rows, ids, complete


def ashby_postal(item: dict) -> dict:
    address = item.get("address")
    if not isinstance(address, dict):
        return {}
    postal = address.get("postalAddress")
    return postal if isinstance(postal, dict) else {}


def ashby_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    token = source["external_key"]
    payload = json.loads(fetch(list_url(source)))
    jobs = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(jobs, list):
        return [], [], False
    rows = []
    ids = []
    for item in jobs:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        # Unlisted postings are not public. Leaving them out of the id list
        # lets a later complete read mark a previously stored copy removed.
        if item.get("isListed") is False:
            continue
        external_id = f"ashby:{token}:{item.get('id')}"
        ids.append(external_id)
        if not title_in_scope(source, item.get("title") or ""):
            continue
        published = parse_time(item.get("publishedAt"))
        postal = ashby_postal(item)
        workplace = item.get("workplaceType") if isinstance(item.get("workplaceType"), str) else None
        if not workplace and item.get("isRemote") is True:
            workplace = "remote"
        employment = item.get("employmentType") if isinstance(item.get("employmentType"), str) else None
        row = build_row(
            external_id=external_id,
            company=source["company"],
            title=item.get("title") or "",
            location=item.get("location") or "",
            apply_url=item.get("jobUrl") or item.get("applyUrl") or "",
            provider="ashby",
            portal="Ashby ATS",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=item.get("descriptionPlain") or item.get("descriptionHtml") or "",
            posted=published,
            published=published,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            workplace=workplace,
            country_name=postal.get("addressCountry") if isinstance(postal.get("addressCountry"), str) else None,
            locality=postal.get("addressLocality") if isinstance(postal.get("addressLocality"), str) else None,
            region=postal.get("addressRegion") if isinstance(postal.get("addressRegion"), str) else None,
            department=joined_names(item.get("department")),
            employment_type=employment,
        )
        if row:
            rows.append(row)
    return rows, ids, True


def job_ad_text(detail: dict) -> str:
    job_ad = detail.get("jobAd")
    if not isinstance(job_ad, dict):
        return ""
    sections = job_ad.get("sections")
    parts: list[str] = []
    if isinstance(sections, dict):
        values = list(sections.values())
    elif isinstance(sections, list):
        values = sections
    else:
        values = []
    for value in values:
        if isinstance(value, str):
            parts.append(value)
        elif isinstance(value, dict) and isinstance(value.get("text"), str):
            parts.append(value["text"])
    return "\n".join(parts)


def smartrecruiters_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    token = source["external_key"]
    collected: list[dict] = []
    seen: set[str] = set()
    total = None
    start = source.get("resume_offset")
    offset = start if isinstance(start, int) and start > 0 else 0
    complete = True
    failed_at = None
    for _ in range(30):
        url = (
            "https://api.smartrecruiters.com/v1/companies/"
            f"{token}/postings?limit={SMART_PAGE}&offset={offset}&destination=PUBLIC"
        )
        try:
            payload = json.loads(fetch(url))
        except (json.JSONDecodeError, OSError, ValueError, TimeoutError, RuntimeError, SourceBudgetExceeded):
            failed_at = offset
            complete = False
            break
        if not isinstance(payload, dict):
            failed_at = offset
            complete = False
            break
        if total is None:
            total = payload.get("totalFound")
        content = payload.get("content") if isinstance(payload.get("content"), list) else []
        fresh = []
        for item in content:
            if not isinstance(item, dict):
                continue
            posting_id = str(item.get("id") or "")
            if not posting_id or posting_id in seen:
                continue
            seen.add(posting_id)
            fresh.append(item)
        collected.extend(fresh)
        if not content or not fresh:
            break
        offset += SMART_PAGE
        if isinstance(total, int) and offset >= total:
            break
    else:
        complete = False
    if failed_at is not None:
        # The failed page is not durable until its earlier rows are stored.
        source["fetched_resume_offset"] = failed_at
    else:
        source["clear_resume_offset"] = True
    if not isinstance(total, int) or len(collected) < total or start:
        complete = False
    rows = []
    ids = []
    student_only = "student_programs" in (source.get("categories") or [])
    resume_id = source.get("detail_resume_id") if isinstance(source.get("detail_resume_id"), str) else None
    present_ids = {str(item.get("id") or "") for item in collected if isinstance(item, dict)}
    skipping = bool(resume_id) and resume_id in present_ids
    # A provider error leaves a hole. The fetched cursor stays in front of that
    # hole so a later success cannot mark the failed posting as already stored.
    hole = False
    for item in collected:
        posting_id = str(item.get("id"))
        list_title = item.get("name") if isinstance(item.get("name"), str) else ""
        list_employment = None
        list_kind = item.get("typeOfEmployment")
        if isinstance(list_kind, dict) and isinstance(list_kind.get("label"), str):
            list_employment = list_kind["label"]
        if student_only and not student_program(list_title, list_employment):
            continue
        external_id = f"smartrecruiters:{token}:{posting_id}"
        ids.append(external_id)
        if skipping:
            if posting_id == resume_id:
                skipping = False
            continue
        if not title_in_scope(source, list_title):
            continue
        try:
            detail = json.loads(fetch(f"https://api.smartrecruiters.com/v1/companies/{token}/postings/{posting_id}"))
        except SourceBudgetExceeded:
            complete = False
            break
        except (json.JSONDecodeError, OSError, ValueError, TimeoutError, RuntimeError):
            if not hole:
                source["unresolved_detail_id"] = posting_id
            hole = True
            complete = False
            continue
        if not isinstance(detail, dict):
            if not hole:
                source["unresolved_detail_id"] = posting_id
            hole = True
            complete = False
            continue
        location = detail.get("location") if isinstance(detail.get("location"), dict) else {}
        if not location and isinstance(item.get("location"), dict):
            location = item["location"]
        workplace = None
        if location.get("remote") is True:
            workplace = "remote"
        elif location.get("hybrid") is True:
            workplace = "hybrid"
        employment = None
        kind = detail.get("typeOfEmployment") or item.get("typeOfEmployment")
        if isinstance(kind, dict) and isinstance(kind.get("label"), str):
            employment = kind["label"]
        released = parse_time(detail.get("releasedDate") or item.get("releasedDate"))
        city = location.get("city") if isinstance(location.get("city"), str) else None
        row = build_row(
            external_id=external_id,
            company=source["company"],
            title=detail.get("name") or item.get("name") or "",
            location=location.get("fullLocation") or "",
            apply_url=detail.get("postingUrl") or "",
            provider="smartrecruiters",
            portal="SmartRecruiters",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=job_ad_text(detail),
            posted=released,
            published=released,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            workplace=workplace,
            country_code=location.get("country") if isinstance(location.get("country"), str) else None,
            locality=city,
            department=joined_names(detail.get("department") or item.get("department")),
            employment_type=employment,
            keep_listed=True,
        )
        if row and student_only:
            row = annotate_listing(row, f"{row.get('title', '')}\n{job_ad_text(detail)}", now)
        if row:
            rows.append(row)
        if not hole:
            source["fetched_detail_resume_id"] = posting_id
    else:
        if complete:
            source["clear_detail_resume"] = True
            source.pop("fetched_detail_resume_id", None)
            source.pop("unresolved_detail_id", None)
    return rows, ids, complete


def workable_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    token = source["external_key"]
    payload = json.loads(fetch(list_url(source)))
    jobs = payload.get("jobs") if isinstance(payload, dict) else None
    if not isinstance(jobs, list):
        return [], [], False
    rows = []
    ids = []
    for item in jobs:
        if not isinstance(item, dict):
            continue
        short = item.get("shortcode") or item.get("id")
        if not short:
            continue
        external_id = f"workable:{token}:{short}"
        ids.append(external_id)
        if not title_in_scope(source, item.get("title") or ""):
            continue
        location = item.get("location") if isinstance(item.get("location"), dict) else {}
        country = location.get("country") if isinstance(location.get("country"), str) else None
        code = country.strip() if isinstance(country, str) and len(country.strip()) == 2 else None
        country_name = None if code else country
        published = parse_time(item.get("published_on") if isinstance(item.get("published_on"), str) else None)
        apply_url = item.get("url") if isinstance(item.get("url"), str) else ""
        if not apply_url.startswith("https://"):
            short_text = str(short)
            apply_url = f"https://apply.workable.com/j/{short_text}"
        row = build_row(
            external_id=external_id,
            company=source["company"],
            title=item.get("title") or "",
            location=" ".join(part for part in (location.get("city"), location.get("region"), country) if isinstance(part, str) and part.strip()),
            apply_url=apply_url,
            provider="workable",
            portal="Workable",
            company_type=source.get("company_type") or "Product Company",
            organization_type=source.get("organization_type"),
            description=item.get("description") or item.get("title") or "",
            posted=published,
            published=published,
            now=now,
            source_id=source.get("id"),
            organization_id=source.get("organization_id"),
            workplace="remote" if location.get("telecommuting") is True else None,
            country_code=code,
            country_name=country_name,
            locality=location.get("city") if isinstance(location.get("city"), str) else None,
            department=item.get("department") if isinstance(item.get("department"), str) else None,
        )
        if row:
            rows.append(row)
    return rows, ids, True


def announcement_rows(*_args: object, **_kwargs: object) -> list[dict]:
    """Disabled. A program page existing is not an active opportunity."""
    return []


def rss_time(value: str | None) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = parsedate_to_datetime(value.strip())
    except (TypeError, ValueError, IndexError, OverflowError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def feed_external_id(provider: str, token: str, apply_url: str) -> str:
    path = urllib.parse.urlparse(apply_url).path.rstrip("/").split("/")[-1]
    short = path if slug_ok(path) else hashlib.sha256(apply_url.encode()).hexdigest()[:20]
    return f"{provider}:{token}:{short}"[:180]


def documented_feed_url(source: dict) -> str:
    provider = source["provider"]
    url = source.get("source_url") or ""
    kind = public_feed_kind(url)
    if kind != (provider, source.get("external_key")):
        raise KeyError(provider)
    return url


def feed_listing(source: dict, now: datetime, *, external_id: str, title: str, apply_url: str, location: str, published: datetime | None, description: str) -> dict | None:
    return build_row(
        external_id=external_id,
        company=source["company"],
        title=title,
        location=location,
        apply_url=apply_url,
        provider=source["provider"],
        portal=source["provider"].title(),
        company_type=source.get("company_type") or "Product Company",
        organization_type=source.get("organization_type"),
        description=description or title,
        posted=published,
        published=published,
        now=now,
        source_id=source.get("id"),
        organization_id=source.get("organization_id"),
    )


def teamtailor_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    body = fetch(documented_feed_url(source))
    try:
        root = ET.fromstring(body or "")
    except ET.ParseError:
        return [], [], False
    rows = []
    ids = []
    token = source["external_key"]
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if not title or not link.startswith("https://"):
            continue
        external_id = feed_external_id("teamtailor", token, link)
        ids.append(external_id)
        if not title_in_scope(source, title):
            continue
        location = (item.findtext("location") or "").strip()
        published = rss_time(item.findtext("pubDate"))
        row = feed_listing(
            source, now, external_id=external_id, title=title, apply_url=link,
            location=location, published=published, description=item.findtext("description") or title,
        )
        if row:
            rows.append(row)
    return rows, ids, True


def recruitee_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    try:
        payload = json.loads(fetch(documented_feed_url(source)) or "")
    except json.JSONDecodeError:
        return [], [], False
    offers = payload.get("offers") if isinstance(payload, dict) else None
    if not isinstance(offers, list):
        return [], [], False
    rows = []
    ids = []
    token = source["external_key"]
    for offer in offers:
        if not isinstance(offer, dict):
            continue
        title = str(offer.get("title") or "").strip()
        link = str(offer.get("careers_url") or "")
        if not title or not link.startswith("https://"):
            continue
        external_id = feed_external_id("recruitee", token, link)
        ids.append(external_id)
        if not title_in_scope(source, title):
            continue
        place = offer.get("location")
        location = place.strip() if isinstance(place, str) else ""
        if isinstance(place, dict):
            city = place.get("city") if isinstance(place.get("city"), str) else ""
            country = place.get("country") if isinstance(place.get("country"), str) else ""
            location = " ".join(part for part in (city, country) if part.strip())
        published = parse_time(offer.get("published_at") if isinstance(offer.get("published_at"), str) else None)
        row = feed_listing(
            source, now, external_id=external_id, title=title, apply_url=link,
            location=location, published=published, description=str(offer.get("description") or title),
        )
        if row:
            rows.append(row)
    return rows, ids, True


def personio_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    body = fetch(documented_feed_url(source))
    try:
        root = ET.fromstring(body or "")
    except ET.ParseError:
        return [], [], False
    if root.tag != "workzag-jobs":
        return [], [], False
    rows = []
    ids = []
    token = source["external_key"]
    for position in root.findall("position"):
        title = (position.findtext("name") or "").strip()
        link = (position.findtext("jobDescriptions/jobDescription/url") or position.findtext("url") or "").strip()
        if not title or not link.startswith("https://"):
            continue
        external_id = feed_external_id("personio", token, link)
        ids.append(external_id)
        if not title_in_scope(source, title):
            continue
        office = (position.findtext("office") or "").strip()
        published = parse_time(position.findtext("createdAt"))
        row = feed_listing(
            source, now, external_id=external_id, title=title, apply_url=link,
            location=office, published=published, description=title,
        )
        if row:
            rows.append(row)
    return rows, ids, True


def list_url(source: dict) -> str:
    token = source["external_key"]
    provider = source["provider"]
    if provider in {"teamtailor", "recruitee", "personio"}:
        return documented_feed_url(source)
    host = ALLOWED_HOSTS[provider]
    if provider == "greenhouse":
        return f"https://{host}/v1/boards/{token}/jobs?content=true&pay_transparency=true"
    if provider == "lever":
        return f"https://{host}/v0/postings/{token}?mode=json&limit={LEVER_PAGE}&skip=0"
    if provider == "ashby":
        return f"https://{host}/posting-api/job-board/{token}"
    if provider == "smartrecruiters":
        return f"https://{host}/v1/companies/{token}/postings?limit={SMART_PAGE}&offset=0&destination=PUBLIC"
    if provider == "workable":
        return f"https://{host}/api/v1/widget/accounts/{token}"
    raise KeyError(provider)


def jsonld_rows(fetch: Callable[[str], str], source: dict, now: datetime) -> tuple[list[dict], list[str], bool]:
    from ingest.jsonld import job_posting_pages

    return job_posting_pages(fetch, source, now)


ADAPTERS = {
    "greenhouse": greenhouse_rows,
    "lever": lever_rows,
    "ashby": ashby_rows,
    "smartrecruiters": smartrecruiters_rows,
    "workable": workable_rows,
    "teamtailor": teamtailor_rows,
    "recruitee": recruitee_rows,
    "personio": personio_rows,
    "jsonld": jsonld_rows,
}
