#!/usr/bin/env python3
"""Fetch public India tech openings and upsert them into public.jobs.

Uses only the Python standard library. Reads SUPABASE_URL or
NEXT_PUBLIC_SUPABASE_URL, plus SUPABASE_SERVICE_ROLE_KEY, from the
environment or from .env.local. GitHub Actions calls this every six hours.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

USER_AGENT = "job-tracker/0.2 (+https://localhost)"
TIMEOUT = 20

GREENHOUSE = [
    ("razorpay", "Razorpay", "High-Growth Startup"),
    ("postman", "Postman", "Product Company"),
    ("browserstack", "BrowserStack", "Product Company"),
    ("freshworks", "Freshworks", "Product Company"),
    ("stripe", "Stripe", "Top MNC"),
    ("figma", "Figma", "Product Company"),
    ("atlassian", "Atlassian", "Top MNC"),
]

LEVER = [
    ("spotify", "Spotify", "Top MNC"),
    ("netflix", "Netflix", "Top MNC"),
    ("palantir", "Palantir", "Product Company"),
]

ASHBY = [
    ("notion", "Notion", "Product Company"),
    ("ramp", "Ramp", "High-Growth Startup"),
    ("linear", "Linear", "High-Growth Startup"),
    ("vercel", "Vercel", "High-Growth Startup"),
]

CITY_RULES = [
    (r"coimbatore|kovai", "Coimbatore"),
    (r"bengaluru|bangalore", "Bengaluru"),
    (r"chennai|madras", "Chennai"),
    (r"hyderabad", "Hyderabad"),
    (r"\bpune\b", "Pune"),
    (r"mumbai|bombay", "Mumbai"),
    (r"delhi|gurgaon|gurugram|noida|ncr", "Delhi NCR"),
    (r"remote|anywhere|india", "Remote India"),
]

ROLE_RULES = [
    (r"design|product designer|ux|ui\b", "Product / Design"),
    (r"machine learning|data scien|\bml\b|ai\b|analytics", "Data / AI / ML"),
    (r"devops|sre|site reliability|platform infra|infrastructure", "DevOps / SRE"),
    (r"frontend|front-end|full stack|full-stack|react|android|ios", "Frontend / Full-Stack"),
    (r"backend|back-end|cloud|api\b|distributed", "Backend / Cloud"),
]


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        return response.read().decode("utf-8", "replace")


def parse_time(value: str | None) -> datetime | None:
    if not value:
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


def normalize_city(location: str) -> str | None:
    haystack = location.lower()
    if not re.search(r"india|bengaluru|bangalore|chennai|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|coimbatore|remote", haystack):
        return None
    for pattern, city in CITY_RULES:
        if re.search(pattern, haystack):
            return city
    return "Remote India"


def infer_role(title: str, description: str) -> str:
    haystack = f"{title} {description}".lower()
    for pattern, role in ROLE_RULES:
        if re.search(pattern, haystack):
            return role
    return "Software Engineering"


def infer_experience(title: str, description: str) -> str:
    haystack = f"{title} {description}".lower()
    if re.search(r"fresher|new grad|graduate|intern|0-1|0–1|entry", haystack):
        return "Fresher / 0-1 yr"
    if re.search(r"staff|principal|lead|5\+|8\+|senior staff", haystack):
        return "5+ yrs"
    if re.search(r"senior|3-5|3–5|5 years|mid-senior", haystack):
        return "3-5 yrs"
    if re.search(r"junior|1-3|1–3|sde i|sde-1", haystack):
        return "1-3 yrs"
    return "1-3 yrs"


def freshness(posted: datetime, now: datetime) -> tuple[str, bool]:
    age = now - posted
    if age <= timedelta(hours=24):
        return "New (<24h)", False
    if age <= timedelta(days=7):
        return "Fresh (<7d)", False
    if age <= timedelta(days=30):
        return "Aging (7-30d)", False
    return "Stale (>30d)", True


def job_row(
    *,
    external_id: str,
    company: str,
    title: str,
    location: str,
    apply_url: str,
    source_ats: str,
    source_portal: str,
    company_type: str,
    description: str,
    posted: datetime,
    now: datetime,
) -> dict:
    city = normalize_city(location) or "Remote India"
    status, stale = freshness(posted, now)
    snippet = re.sub(r"\s+", " ", description).strip()[:280]
    return {
        "external_id": external_id,
        "company": company,
        "title": title.strip() or "Software Engineer",
        "location": location.strip() or city,
        "apply_url": apply_url,
        "source_ats": source_ats,
        "description_snippet": snippet,
        "posted_at": posted.isoformat(),
        "is_stale": stale,
        "role_category": infer_role(title, description),
        "experience_band": infer_experience(title, description),
        "city": city,
        "company_type": company_type,
        "source_portal": source_portal,
        "freshness_status": status,
    }


def greenhouse_jobs(token: str, company: str, company_type: str, now: datetime) -> list[dict]:
    payload = json.loads(fetch(f"https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true"))
    rows = []
    for item in payload.get("jobs", []):
        location = (item.get("location") or {}).get("name") or ""
        if normalize_city(location) is None and "india" not in location.lower():
            continue
        posted = parse_time(item.get("updated_at") or item.get("first_published")) or now
        rows.append(
            job_row(
                external_id=f"greenhouse:{token}:{item.get('id')}",
                company=company,
                title=item.get("title") or "",
                location=location,
                apply_url=item.get("absolute_url") or f"https://boards.greenhouse.io/{token}",
                source_ats="greenhouse",
                source_portal="Greenhouse ATS",
                company_type=company_type,
                description=item.get("content") or item.get("title") or "",
                posted=posted,
                now=now,
            )
        )
    return rows


def lever_jobs(token: str, company: str, company_type: str, now: datetime) -> list[dict]:
    payload = json.loads(fetch(f"https://api.lever.co/v0/postings/{token}?mode=json"))
    rows = []
    for item in payload:
        categories = item.get("categories") or {}
        location = categories.get("location") or ""
        if normalize_city(location) is None:
            continue
        posted_ms = item.get("createdAt")
        posted = datetime.fromtimestamp(posted_ms / 1000, tz=timezone.utc) if posted_ms else now
        rows.append(
            job_row(
                external_id=f"lever:{token}:{item.get('id')}",
                company=company,
                title=item.get("text") or "",
                location=location,
                apply_url=item.get("hostedUrl") or item.get("applyUrl") or f"https://jobs.lever.co/{token}",
                source_ats="lever",
                source_portal="Lever ATS",
                company_type=company_type,
                description=item.get("descriptionPlain") or item.get("description") or "",
                posted=posted,
                now=now,
            )
        )
    return rows


def ashby_jobs(token: str, company: str, company_type: str, now: datetime) -> list[dict]:
    payload = json.loads(fetch(f"https://api.ashbyhq.com/posting-api/job-board/{token}"))
    rows = []
    for item in payload.get("jobs", []):
        location = item.get("location") or ""
        if normalize_city(location) is None:
            continue
        posted = parse_time(item.get("publishedAt")) or now
        rows.append(
            job_row(
                external_id=f"ashby:{token}:{item.get('id')}",
                company=company,
                title=item.get("title") or "",
                location=location,
                apply_url=item.get("jobUrl") or item.get("applyUrl") or f"https://jobs.ashbyhq.com/{token}",
                source_ats="ashby",
                source_portal="Ashby ATS",
                company_type=company_type,
                description=item.get("descriptionPlain") or item.get("descriptionHtml") or "",
                posted=posted,
                now=now,
            )
        )
    return rows


def rss_jobs(url: str, now: datetime) -> list[dict]:
    raw = fetch(url)
    root = ET.fromstring(raw)
    rows = []
    for item in root.findall(".//item") + root.findall(".//{http://www.w3.org/2005/Atom}entry"):
        title = (item.findtext("title") or item.findtext("{http://www.w3.org/2005/Atom}title") or "").strip()
        link = item.findtext("link") or ""
        if not link:
            link_node = item.find("{http://www.w3.org/2005/Atom}link")
            link = link_node.get("href") if link_node is not None else ""
        description = item.findtext("description") or item.findtext("{http://www.w3.org/2005/Atom}summary") or title
        location = title + " " + description
        if normalize_city(location) is None:
            continue
        posted = parse_time(item.findtext("pubDate") or item.findtext("{http://www.w3.org/2005/Atom}updated")) or now
        portal = "LinkedIn Feed" if "linkedin" in url.lower() else "Naukri Feed" if "naukri" in url.lower() else "Direct Career Portal"
        rows.append(
            job_row(
                external_id=f"rss:{hashlib.sha256(link.encode()).hexdigest()[:16]}",
                company=title.split(" at ")[-1][:80] if " at " in title else "India career portal",
                title=title[:140],
                location="India",
                apply_url=link or url,
                source_ats="rss",
                source_portal=portal,
                company_type="Product Company",
                description=description,
                posted=posted,
                now=now,
            )
        )
    return rows


def collect(now: datetime) -> list[dict]:
    rows: list[dict] = []
    boards = [
        ("greenhouse", GREENHOUSE, greenhouse_jobs),
        ("lever", LEVER, lever_jobs),
        ("ashby", ASHBY, ashby_jobs),
    ]
    for label, companies, loader in boards:
        for token, company, company_type in companies:
            try:
                found = loader(token, company, company_type, now)
                print(f"{label}:{token} {len(found)}")
                rows.extend(found)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, ValueError) as error:
                print(f"{label}:{token} skipped ({error.__class__.__name__})")

    for url in filter(None, os.environ.get("JOB_RSS_URLS", "").split(",")):
        try:
            found = rss_jobs(url.strip(), now)
            print(f"rss {len(found)}")
            rows.extend(found)
        except (urllib.error.URLError, TimeoutError, ET.ParseError, ValueError) as error:
            print(f"rss skipped ({error.__class__.__name__})")
    return rows


def upsert(url: str, key: str, rows: list[dict]) -> None:
    if not rows:
        print("no rows to upsert")
        return
    endpoint = url.rstrip("/") + "/rest/v1/jobs?on_conflict=external_id"
    payload = json.dumps(rows).encode("utf-8")
    request = urllib.request.Request(
        endpoint,
        data=payload,
        method="POST",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        print(f"upsert {response.status} rows={len(rows)}")


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    url = os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.", file=sys.stderr)
        return 1
    now = datetime.now(timezone.utc)
    rows = collect(now)
    deduped = {row["external_id"]: row for row in rows}
    upsert(url, key, list(deduped.values()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
