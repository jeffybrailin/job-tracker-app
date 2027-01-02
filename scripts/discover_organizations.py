#!/usr/bin/env python3
"""Register organizations only from documented public ATS boards.

Accelerator and investor portfolios stay candidates until an official feed
exists. This command does not crawl those sites and does not create a job
because a company exists. Enabled sources are synced later by fetch_jobs.py,
which the scheduled workflow already runs.
"""

from __future__ import annotations

import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from ingest.discover import (
    BLOCKED_BOARDS,
    CANDIDATE_ECOSYSTEMS,
    CAREER_PATHS,
    ats_from_url,
    board_candidates,
    career_page_locs,
    careers_url_for,
    choose_child_sitemap,
    extract_ats_references,
    host_allowed,
    linked_board_acceptable,
    names_match,
    normalize_org_name,
    robots_allows,
    should_disable_source,
    sitemap_directives,
    sitemap_is_index,
    sitemap_locs,
)
from ingest.it_boards import INDIA_EXPANSION_BOARDS, IT_BOARD_CANDIDATES
from ingest.programs import PROGRAMS, phrases_present
from ingest.registry import rest_json, slug_ok

USER_AGENT = "GrowTrack/1.0 (+career discovery)"
TIMEOUT = 12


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


def fetch_status(url: str) -> tuple[int | str, bytes]:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
        return "refused", b""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/html"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, response.read(1_500_000)
    except urllib.error.HTTPError as error:
        return error.code, b""
    except (urllib.error.URLError, TimeoutError) as error:
        return error.__class__.__name__, b""


def probe_board(provider: str, token: str) -> tuple[int | str, str | None]:
    if provider == "greenhouse":
        status, body = fetch_status(f"https://boards-api.greenhouse.io/v1/boards/{token}")
        name = None
        if status == 200 and body:
            try:
                raw = json.loads(body).get("name")
                name = raw.strip() if isinstance(raw, str) else None
            except json.JSONDecodeError:
                name = None
        return status, name or None
    if provider == "smartrecruiters":
        status, body = fetch_status(
            f"https://api.smartrecruiters.com/v1/companies/{token}/postings?limit=1&offset=0&destination=PUBLIC"
        )
        name = None
        if status == 200 and body:
            try:
                content = json.loads(body).get("content") or []
                if content and isinstance(content[0], dict):
                    company = content[0].get("company") or {}
                    raw = company.get("name")
                    name = raw.strip() if isinstance(raw, str) else None
            except json.JSONDecodeError:
                name = None
        return status, name
    if provider == "lever":
        status, _body = fetch_status(f"https://api.lever.co/v0/postings/{token}?mode=json&limit=1")
        return status, None
    if provider == "ashby":
        status, _body = fetch_status(f"https://api.ashbyhq.com/posting-api/job-board/{token}")
        return status, None
    if provider == "workable":
        status, body = fetch_status(f"https://apply.workable.com/api/v1/widget/accounts/{token}")
        name = None
        if status == 200 and body:
            try:
                raw = json.loads(body).get("name")
                name = raw.strip() if isinstance(raw, str) else None
            except json.JSONDecodeError:
                name = None
        return status, name
    return "unsupported", None


def public_list_ok(provider: str, token: str) -> bool:
    if provider == "greenhouse":
        return greenhouse_list_ok(token)
    if provider == "lever":
        status, body = fetch_status(f"https://api.lever.co/v0/postings/{token}?mode=json&limit=1")
        return status == 200 and body.lstrip().startswith("[")
    if provider == "ashby":
        status, body = fetch_status(f"https://api.ashbyhq.com/posting-api/job-board/{token}")
        if status != 200:
            return False
        try:
            data = json.loads(body)
        except json.JSONDecodeError:
            return False
        return isinstance(data, dict) and isinstance(data.get("jobs"), list)
    if provider == "workable":
        status, body = fetch_status(f"https://apply.workable.com/api/v1/widget/accounts/{token}")
        if status != 200:
            return False
        try:
            data = json.loads(body)
        except json.JSONDecodeError:
            return False
        return isinstance(data, dict) and isinstance(data.get("jobs"), list)
    if provider == "smartrecruiters":
        status, body = fetch_status(
            f"https://api.smartrecruiters.com/v1/companies/{token}/postings?limit=1&destination=PUBLIC"
        )
        return status == 200 and bool(body)
    return False


def read_public(start: str, timeout: int = TIMEOUT) -> tuple[str | None, str]:
    parsed = urllib.parse.urlparse(start)
    if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
        return None, ""
    opener = urllib.request.build_opener(LimitedRedirect)
    request = urllib.request.Request(start, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xml,text/plain"})
    try:
        with opener.open(request, timeout=timeout) as response:
            return response.geturl(), response.read(400_000).decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException):
        return None, ""


def _collect_boards(final: str, html: str, seen: set[tuple[str, str]]) -> list[dict]:
    found: list[dict] = []
    redirected = ats_from_url(final or "")
    if redirected and redirected not in seen:
        seen.add(redirected)
        found.append({"provider": redirected[0], "token": redirected[1], "via": "redirect"})
    for provider, token in extract_ats_references(html):
        if (provider, token) not in seen:
            seen.add((provider, token))
            found.append({"provider": provider, "token": token, "via": "link"})
    return found


def sitemap_boards(website: str, timeout: int = TIMEOUT) -> list[dict]:
    """One robots file, one sitemap, and at most four career pages on that host.

    Used only when the career HTML itself has no ATS link. Tokens are not guessed.
    """
    parsed = urllib.parse.urlparse(website)
    hostname = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or parsed.username or not host_allowed(hostname):
        return []
    root = f"https://{hostname}"
    _robots_final, robots = read_public(root + "/robots.txt", timeout)
    directive = sitemap_directives(robots, limit=1)
    target = directive[0] if directive else ""
    target_path = urllib.parse.urlparse(target).path if target else ""
    if target and (
        urllib.parse.urlparse(target).hostname != hostname
        or not robots_allows(robots, target_path or "/")
    ):
        target = ""
    if not target and robots_allows(robots, "/sitemap.xml"):
        target = root + "/sitemap.xml"
    if not target:
        return []
    _final, xml = read_public(target, timeout)
    found = _collect_boards(_final or "", xml, set())
    if found:
        return found
    page_xml = xml
    if sitemap_is_index(xml):
        child = choose_child_sitemap(sitemap_locs(xml, limit=40))
        child_host = urllib.parse.urlparse(child or "").hostname
        child_path = urllib.parse.urlparse(child or "").path or "/"
        if child and child_host == hostname and robots_allows(robots, child_path):
            _child_final, page_xml = read_public(child, timeout)
            found = _collect_boards(_child_final or "", page_xml, set())
            if found:
                return found
    seen: set[tuple[str, str]] = set()
    pages: list[dict] = []
    for page in career_page_locs(sitemap_locs(page_xml, limit=40), hostname, limit=4):
        path = urllib.parse.urlparse(page).path or "/"
        if not robots_allows(robots, path):
            continue
        final, html = read_public(page, timeout)
        pages.extend(_collect_boards(final or "", html, seen))
        if pages:
            break
        time.sleep(0.2)
    return pages


def career_boards(website: str, timeout: int = TIMEOUT) -> list[dict]:
    """Find ATS boards linked from an official site. Does not invent a token from the company name."""
    parsed = urllib.parse.urlparse(website)
    if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
        return []
    base = website.rstrip("/")
    found: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for path in ("", *CAREER_PATHS):
        final, html = read_public(base + path, timeout)
        if not final and not html:
            time.sleep(0.2)
            continue
        found.extend(_collect_boards(final or "", html, seen))
        if found:
            break
        time.sleep(0.2)
    if found:
        return found
    for board in sitemap_boards(website, timeout):
        key = (board["provider"], board["token"])
        if key not in seen:
            seen.add(key)
            found.append(board)
    return found


def list_rows(url: str, key: str, path: str) -> list[dict]:
    _status, payload = rest_json(url, key, "GET", path)
    return payload if isinstance(payload, list) else []


def find_org(url: str, key: str, name: str) -> dict | None:
    quoted = urllib.parse.quote(name)
    rows = list_rows(url, key, f"/rest/v1/organizations?select=id,name,website&name=eq.{quoted}&limit=1")
    return rows[0] if rows else None


def find_source(url: str, key: str, provider: str, token: str) -> dict | None:
    rows = list_rows(
        url,
        key,
        "/rest/v1/sources?select=id,provider,external_key,enabled,organization_id"
        f"&provider=eq.{urllib.parse.quote(provider)}&external_key=eq.{urllib.parse.quote(token)}&limit=1",
    )
    return rows[0] if rows else None


def register(url: str, key: str, provider: str, token: str, name: str) -> str:
    if not slug_ok(token) or not name.strip():
        return "skipped (missing name or token)"
    existing_source = find_source(url, key, provider, token)
    if existing_source:
        return "already registered"
    org = find_org(url, key, name.strip())
    if org is None:
        _status, created = rest_json(
            url,
            key,
            "POST",
            "/rest/v1/organizations",
            {
                "name": name.strip()[:140],
                "organization_type": "employer",
                "careers_url": careers_url_for(provider, token),
            },
        )
        if not isinstance(created, list) or not created:
            return "organization insert failed"
        org = created[0]
    rest_json(
        url,
        key,
        "POST",
        "/rest/v1/sources",
        {
            "name": f"{name.strip()} careers"[:140],
            "organization_id": org["id"],
            "source_url": careers_url_for(provider, token),
            "source_type": "job_board_api",
            "provider": provider,
            "external_key": token,
            "enabled": True,
            "terms_review_status": "permitted",
            "categories": ["job", "internship", "it_focus"] if (provider, token) in IT_BOARD_CANDIDATES else ["job", "internship"],
            "polling_interval_hours": 4,
            "access_notes": (
                "Public list API returned HTTP 200 and stated this organization name. "
                "No API key. Applications are not submitted. Industry, headquarters, and funding are unknown."
            ),
            "rate_limit_per_minute": 30,
        },
    )
    return "registered"


def disable_source(url: str, key: str, source_id: str) -> None:
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{source_id}", {"enabled": False}, prefer="return=minimal")


class LimitedRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlparse(newurl)
        if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def follow_ats(start: str) -> str | None:
    parsed = urllib.parse.urlparse(start)
    if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
        return None
    opener = urllib.request.build_opener(LimitedRedirect)
    request = urllib.request.Request(start, headers={"User-Agent": USER_AGENT})
    try:
        with opener.open(request, timeout=TIMEOUT) as response:
            response.read(256)
            return response.geturl()
    except (urllib.error.URLError, TimeoutError):
        return None


def career_redirect(website: str) -> tuple[str, str] | None:
    parsed = urllib.parse.urlparse(website)
    if parsed.scheme != "https" or parsed.username or not host_allowed(parsed.hostname):
        return None
    base = website.rstrip("/")
    for path in CAREER_PATHS:
        final = follow_ats(base + path)
        if not final:
            continue
        found = ats_from_url(final)
        if found:
            return found
        time.sleep(0.3)
    return None


class _SameHost(urllib.request.HTTPRedirectHandler):
    def __init__(self, host: str):
        super().__init__()
        self._host = host.lower()

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlparse(newurl)
        if parsed.scheme != "https" or parsed.username or (parsed.hostname or "").lower() != self._host:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_exact(page_url: str) -> tuple[int | str, str]:
    parsed = urllib.parse.urlparse(page_url)
    if parsed.scheme != "https" or parsed.username or not parsed.hostname or not host_allowed(parsed.hostname):
        return "refused", ""
    opener = urllib.request.build_opener(_SameHost(parsed.hostname))
    request = urllib.request.Request(
        page_url,
        headers={"User-Agent": "GrowTrackResearchCheck/1.0", "Accept": "text/html"},
    )
    try:
        with opener.open(request, timeout=20) as response:
            return response.status, response.read(1_000_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, ""
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        return error.__class__.__name__, ""


def ensure_org(url: str, key: str, name: str, organization_type: str, careers_url: str | None) -> dict | None:
    org = find_org(url, key, name)
    if org:
        return org
    body = {"name": name[:140], "organization_type": organization_type}
    if careers_url:
        body["careers_url"] = careers_url
    _status, created = rest_json(url, key, "POST", "/rest/v1/organizations", body)
    if isinstance(created, list) and created:
        return created[0]
    return None


def register_source(url: str, key: str, payload: dict) -> str:
    existing = find_source(url, key, payload["provider"], payload["external_key"])
    if existing:
        return "already registered"
    _status, created = rest_json(url, key, "POST", "/rest/v1/sources", payload)
    if isinstance(created, list) and created:
        return "registered"
    return "source insert failed"


def research_only() -> int:
    """Register CERN and catalog pages only after this run reads the live page."""
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    status, name = probe_board("smartrecruiters", "CERN")
    print(f"candidate smartrecruiters:CERN {status} {name or ''}".rstrip())
    if status == 200 and isinstance(name, str) and name.upper().startswith("CERN"):
        careers_status, _body = fetch_status("https://careers.smartrecruiters.com/CERN")
        careers = "https://careers.smartrecruiters.com/CERN" if careers_status == 200 else None
        org = ensure_org(url, key, name.strip(), "research_institute", careers)
        if org is None:
            print("smartrecruiters:CERN organization insert failed")
        else:
            result = register_source(
                url,
                key,
                {
                    "name": "CERN student programs",
                    "organization_id": org["id"],
                    "source_url": "https://api.smartrecruiters.com/v1/companies/CERN/postings?destination=PUBLIC",
                    "source_type": "job_board_api",
                    "provider": "smartrecruiters",
                    "external_key": "CERN",
                    "enabled": True,
                    "terms_review_status": "permitted",
                    "categories": ["student_programs"],
                    "polling_interval_hours": 6,
                    "access_notes": (
                        "Public SmartRecruiters list with destination=PUBLIC. "
                        "Only titles that name a student, intern, fellow, doctoral, trainee, or apprentice program are stored. "
                        "Staff postings are not stored. No API key."
                    ),
                    "rate_limit_per_minute": 20,
                },
            )
            print(f"smartrecruiters:CERN {result}")
    else:
        print("smartrecruiters:CERN not registered; the public company name was not CERN")
    only = None
    if "--only" in sys.argv:
        index = sys.argv.index("--only")
        raw = sys.argv[index + 1] if index + 1 < len(sys.argv) else ""
        only = {item.strip() for item in raw.split(",") if item.strip()}
    for spec in PROGRAMS:
        if only is not None and spec["key"] not in only:
            continue
        page_status, html = fetch_exact(spec["url"])
        present = page_status == 200 and phrases_present(html, spec["must_contain"])
        print(f"candidate official_page:{spec['key']} {page_status} phrases={present}")
        if not present:
            print(f"official_page:{spec['key']} not registered")
            time.sleep(0.5)
            continue
        org = ensure_org(url, key, spec["organization"], spec["organization_type"], spec["url"])
        if org is None:
            print(f"official_page:{spec['key']} organization insert failed")
            continue
        result = register_source(
            url,
            key,
            {
                "name": spec["title"][:140],
                "organization_id": org["id"],
                "source_url": spec["url"],
                "source_type": "announcement_page",
                "provider": "official_page",
                "external_key": spec["key"],
                "enabled": True,
                "terms_review_status": "permitted",
                "categories": ["student_programs"],
                "polling_interval_hours": 24,
                "access_notes": (
                    "Official page returned HTTP 200 and still contained the required phrases on this check. "
                    "A later read that loses those phrases leaves the previous row in place. "
                    "Missing stipend, deadline, and eligibility stay unknown."
                ),
                "rate_limit_per_minute": 6,
            },
        )
        print(f"official_page:{spec['key']} {result}")
        time.sleep(0.5)
    print("Research registration finished. fetch_jobs.py --kind research syncs these sources.")
    return 0


def board_identity_ok(token: str, name: str) -> bool:
    """The public board name must be the token, not a longer name that merely contains it."""

    def compact(value: str) -> str:
        return "".join(ch for ch in value.lower() if ch.isalnum())

    left = compact(token)
    if len(left) < 3:
        return False
    if left == compact(name):
        return True
    # A trailing legal suffix may remain on the public name ("Block, Inc.").
    stripped = compact(normalize_org_name(name))
    return len(stripped) >= 3 and left == stripped


def greenhouse_list_ok(token: str) -> bool:
    list_status, body = fetch_status(f"https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=false")
    if list_status != 200:
        return False
    try:
        data = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return False
    return isinstance(data, dict) and isinstance(data.get("jobs"), list)


def validate_it_candidate(provider: str, token: str, status: int | str, name: str | None) -> bool:
    if status != 200 or not isinstance(name, str) or not name.strip():
        return False
    expected = IT_BOARD_CANDIDATES.get((provider, token))
    if expected:
        if not names_match(expected, name):
            return False
    elif not board_identity_ok(token, name):
        return False
    if provider == "greenhouse":
        return greenhouse_list_ok(token)
    # The SmartRecruiters probe has already read the public list and checked the company name.
    return provider == "smartrecruiters"


def register_new_boards(url: str, key: str, seen: set[tuple[str, str]], candidates: list[tuple[str, str]] | None = None) -> int:
    """Probe unseen public boards. Register only an HTTP 200 response that names the organization."""
    registered = 0
    known = {(str(provider).lower(), str(token).lower()) for provider, token in seen}
    for provider, token in board_candidates() if candidates is None else candidates:
        if (provider.lower(), token.lower()) in known or (provider, token) in BLOCKED_BOARDS:
            continue
        status, name = probe_board(provider, token)
        print(f"candidate {provider}:{token} {status} {name or ''}".rstrip())
        if validate_it_candidate(provider, token, status, name) and isinstance(name, str):
            result = register(url, key, provider, token, name.strip())
            print(f"{provider}:{token} {result}")
            if result == "registered":
                registered += 1
            seen.add((provider, token))
            known.add((provider.lower(), token.lower()))
        time.sleep(0.35)
    return registered


def scan_unlinked_careers(url: str, key: str, seen: set[tuple[str, str]]) -> None:
    """Read ATS links from organizations that have a site and no enabled source."""
    orgs = list_rows(
        url,
        key,
        "/rest/v1/organizations?select=id,name,website,careers_url&or=(website.not.is.null,careers_url.not.is.null)&limit=200",
    )
    enabled = {
        row.get("organization_id")
        for row in list_rows(url, key, "/rest/v1/sources?select=organization_id,enabled&enabled=eq.true")
    }
    checked = 0
    for org in orgs:
        website = org.get("careers_url") or org.get("website")
        if org.get("id") in enabled or not website:
            continue
        if checked >= 24:
            print("career-page check stopped at 24 organizations")
            break
        checked += 1
        boards = career_boards(website)
        if not boards:
            print(f"{org['name']}: no public ATS link on the career page")
            continue
        for board in boards:
            provider, token, via = board["provider"], board["token"], board["via"]
            if (provider, token) in seen or (provider, token) in BLOCKED_BOARDS:
                print(f"{org['name']}: {provider}:{token} already registered or blocked")
                continue
            status, api_name = probe_board(provider, token)
            list_ok = status == 200 and public_list_ok(provider, token)
            if not linked_board_acceptable(org.get("name") or "", provider, via, api_name, list_ok):
                print(f"{org['name']}: {provider}:{token} via {via} status {status} name {api_name or ''} refused")
                continue
            result = register(url, key, provider, token, (org.get("name") or api_name or "").strip())
            print(f"{org['name']}: {provider}:{token} via {via} {result}")
            if result == "registered":
                seen.add((provider, token))
        time.sleep(0.4)


def named_career_pages(argv: list[str]) -> list[tuple[str, str]]:
    """Explicit official pages as https://host|Organization. At most eight. Names are not guessed."""
    pairs: list[tuple[str, str]] = []
    index = 0
    while index < len(argv):
        if argv[index] == "--career-url" and index + 1 < len(argv):
            raw = argv[index + 1].strip()
            url, separator, name = raw.partition("|")
            parsed = urllib.parse.urlparse(url.strip())
            if (
                separator
                and parsed.scheme == "https"
                and not parsed.username
                and host_allowed(parsed.hostname)
                and name.strip()
            ):
                pairs.append((url.strip(), name.strip()))
            else:
                print(f"skipped career url {raw}")
            index += 2
            if len(pairs) >= 8:
                break
            continue
        index += 1
    return pairs


def register_named_careers() -> int:
    """Register boards linked from named official pages. Does not probe the existing catalog."""
    pairs = named_career_pages(sys.argv)
    if not pairs:
        print("no valid career urls")
        return 2
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    sources = list_rows(
        url,
        key,
        "/rest/v1/sources?select=provider,external_key&source_type=eq.job_board_api",
    )
    seen = {(row.get("provider"), row.get("external_key")) for row in sources}
    for website, name in pairs:
        print(f"career page {name} {website}")
        boards = career_boards(website, timeout=8)
        if not boards:
            print(f"{name}: no public ATS link on the career page or sitemap")
            continue
        for board in boards:
            provider, token, via = board["provider"], board["token"], board["via"]
            if (provider, token) in seen or (provider, token) in BLOCKED_BOARDS:
                print(f"{name}: {provider}:{token} already registered or blocked")
                continue
            status, api_name = probe_board(provider, token)
            list_ok = status == 200 and public_list_ok(provider, token)
            if not linked_board_acceptable(name, provider, via, api_name, list_ok):
                print(f"{name}: {provider}:{token} via {via} status {status} name {api_name or ''} refused")
                continue
            result = register(url, key, provider, token, name)
            print(f"{name}: {provider}:{token} via {via} {result}")
            if result == "registered":
                seen.add((provider, token))
        time.sleep(0.4)
    print("Named career pages finished. No token was guessed.")
    return 0


def career_only() -> int:
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    sources = list_rows(
        url,
        key,
        "/rest/v1/sources?select=provider,external_key&source_type=eq.job_board_api",
    )
    seen = {(row.get("provider"), row.get("external_key")) for row in sources}
    scan_unlinked_careers(url, key, seen)
    print("Career-page scan finished. No token was guessed from a company name.")
    return 0


def main() -> int:
    mode = os.environ.get("GROW_TRACK_PIPELINE_MODE", "").strip().lower()
    if mode in {"plan", "dry-run"}:
        print(json.dumps({"status": "planned" if mode == "plan" else "dry-run", "writes": 0, "executed": False}))
        return 0
    if "--career-url" in sys.argv:
        return register_named_careers()
    if "--career-only" in sys.argv:
        return career_only()
    if "--research-only" in sys.argv:
        return research_only()
    expansion_only = "--india-expansion-only" in sys.argv
    candidates_only = "--candidates-only" in sys.argv or expansion_only
    if not candidates_only:
        print("Candidate ecosystems are not activated.")
        for name, reason in CANDIDATE_ECOSYSTEMS:
            print(f"  {name}: {reason}")
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    sources = list_rows(
        url,
        key,
        "/rest/v1/sources?select=id,provider,external_key,enabled,last_successful_at,organizations(name,website)&source_type=eq.job_board_api",
    )
    seen = {(row.get("provider"), row.get("external_key")) for row in sources}
    if candidates_only:
        added = register_new_boards(url, key, seen, list(INDIA_EXPANSION_BOARDS) if expansion_only else None)
        print(f"Candidate registration finished. New sources: {added}. fetch_jobs.py syncs enabled sources.")
        return 0
    for row in sources:
        if not row.get("enabled"):
            continue
        provider = row.get("provider") or ""
        token = row.get("external_key") or ""
        status, _name = probe_board(provider, token)
        print(f"probe {provider}:{token} {status}")
        if should_disable_source(status, row.get("last_successful_at")):
            disable_source(url, key, row["id"])
            print(f"disabled {provider}:{token}; stored jobs were kept")
        elif status != 200:
            print(f"kept {provider}:{token} enabled after probe status {status}")
        time.sleep(0.4)
    register_new_boards(url, key, seen)
    if ("smartrecruiters", "smartrecruiters") not in seen:
        status, name = probe_board("smartrecruiters", "smartrecruiters")
        print(f"candidate smartrecruiters:smartrecruiters {status} {name or ''}".rstrip())
        if status == 200 and name:
            print(f"smartrecruiters:smartrecruiters {register(url, key, 'smartrecruiters', 'smartrecruiters', name)}")
    scan_unlinked_careers(url, key, seen)
    print("Discovery finished. fetch_jobs.py syncs enabled sources. No portfolio company was marked hiring.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
