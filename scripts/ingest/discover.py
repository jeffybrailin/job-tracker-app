"""Bounded organization discovery.

A portfolio page is not a job. Accelerator and investor sites are recorded as
candidates and are not crawled. A board is registered only after a documented public list endpoint returns HTTP 200.
A guessed token still has to match the stated organization name. Lever and Ashby
lists do not include a name, so those boards are accepted only from the employer's
own career page. A sitemap is read only after the career page itself has no ATS
link, and only for one robots file and one sitemap.
"""

from __future__ import annotations

import re
import urllib.parse

from ingest.registry import slug_ok
from ingest.it_boards import IT_BOARD_CANDIDATES

CAREER_PATHS = ("/careers", "/jobs", "/join-us", "/work-with-us")

# Checked again at runtime. A token is not treated as live until the probe returns 200.
def should_disable_source(status: object, last_successful_at: str | None = None) -> bool:
    """Discovery probes never disable a source.

    One HTTP 404, 429, 5xx, or timeout is not enough to turn a board off.
    Repeated fetch failures already set health to degraded or down and leave
    enabled true. last_successful_at is accepted so callers can pass the
    stored timestamp without this function using it as a reason to disable.
    """
    del status, last_successful_at
    return False


GREENHOUSE_CANDIDATES = [
    "stripe",
    "figma",
    "groww",
    "hackerrank",
    "inmobi",
    "druva",
    "gomotive",
    "turing",
    "slice",
    "airbnb",
    "reddit",
    "coinbase",
    "discord",
    "gitlab",
    "databricks",
    "brex",
    "gusto",
    "instacart",
    "robinhood",
    "dropbox",
    "pinterest",
    "affirm",
    "cloudflare",
    "asana",
    "intercom",
    "twilio",
    "mongodb",
    "elastic",
    "datadog",
    "meesho",
    "cred",
    "phonepe",
    "zepto",
    "swiggy",
    "zomato",
    "bharatpe",
    "sharechat",
    "chargebee",
    "clevertap",
    "whatfix",
    "darwinbox",
    "smallcase",
    "nykaa",
    "rapido",
    "urbancompany",
    "flipkart",
    "rippling",
    "deel",
    "plaid",
    "hubspot",
    "snowflake",
    "confluent",
    "hashicorp",
    "crowdstrike",
    "rubrik",
    "anthropic",
    "airtable",
    "scale",
    "anduril",
    "sentry",
    "checkout",
    "webflow",
    "flexport",
    "samsara",
    "verkada",
    "toast",
    "lattice",
    "calendly",
    "fivetran",
    "cockroachlabs",
    "duolingo",
    "chime",
    "sofi",
    "block",
    "adyen",
    "payoneer",
    "justworks",
    "checkr",
    "algolia",
    "launchdarkly",
    "mixpanel",
    "braze",
    "klaviyo",
    "customerio",
    "contentful",
    "planetscale",
    "netlify",
    "fastly",
    "newrelic",
    "okta",
    "zscaler",
    "jfrog",
    "pagerduty",
    "doximity",
    "zocdoc",
    "oscar",
    "collectivehealth",
    "labelbox",
    "scaleai",
    "dataiku",
    "tanium",
    "cultureamp",
    "betterment",
    "public",
    "zenoti",
    "mercury",
    "make",
    "tavily",
    "warp",
    "attentive",
    "yotpo",
    "zoominfo",
    "salesloft",
    "veracode",
    "celonis",
    "monzo",
    "n26",
    "nubank",
    "digit",
    "remotecom",
    "globalizationpartners",
    "storyblok",
    "glide",
]

# Public SmartRecruiters company tokens. A token is registered only when the
# public list returns HTTP 200 and includes the company name.
SMARTRECRUITERS_CANDIDATES = [
    "Bosch",
    "Siemens",
    "ABB",
    "Vodafone",
    "Deloitte",
    "Continental",
    "Swiggy",
    "Freshworks",
    "Whatfix",
]

# These boards returned HTTP 404 and stay disabled. Discovery must not turn them back on.
BLOCKED_BOARDS = {
    ("greenhouse", "razorpay"),
    ("greenhouse", "postman"),
    ("greenhouse", "browserstack"),
    ("greenhouse", "freshworks"),
    ("greenhouse", "atlassian"),
    ("lever", "netflix"),
}


def board_candidates() -> list[tuple[str, str]]:
    rows = [("greenhouse", token) for token in GREENHOUSE_CANDIDATES]
    rows.extend(("smartrecruiters", token) for token in SMARTRECRUITERS_CANDIDATES)
    rows.extend(IT_BOARD_CANDIDATES)
    return [row for row in dict.fromkeys(rows) if row not in BLOCKED_BOARDS]

# No official machine-readable portfolio or careers API was found for these.
# Third-party scrapers, unofficial mirrors, and portfolio dumps are not used.
CANDIDATE_ECOSYSTEMS = [
    ("Y Combinator", "No official portfolio careers API. The yc-oss mirror is unofficial and is not used."),
    ("Techstars", "No official public portfolio careers API found."),
    ("Antler", "No official public portfolio API. Third-party portfolio dumps are not used."),
    ("Entrepreneur First", "No official public portfolio careers API found."),
    ("500 Global", "No official public portfolio careers API found."),
    ("Seedcamp", "No official public portfolio careers API found."),
    ("Startup India", "No official feed of employer ATS identifiers found."),
    ("Peak XV Partners", "No official job API. Portfolio pages are not treated as open roles."),
    ("Accel India", "Accel does not publish a public developer API for its portfolio."),
    ("Blume Ventures", "No official public portfolio careers API found."),
    ("Nexus Venture Partners", "No official public portfolio careers API found."),
    ("Kalaari Capital", "No official public portfolio careers API found."),
    ("100X.VC", "No official public portfolio careers API found."),
    ("Elevation Capital", "No official public portfolio careers API found."),
    ("Lightspeed India", "No official public portfolio careers API found."),
    ("India Quotient", "No official public portfolio careers API found."),
    ("Speciale Invest", "No official public portfolio careers API found."),
]

LEGAL_SUFFIXES = re.compile(r"\b(incorporated|corporation|company|careers|limited|corp|inc|llc|ltd|co)\b", re.I)


def normalize_org_name(value: str) -> str:
    text = value.lower().replace("&", " and ")
    text = LEGAL_SUFFIXES.sub(" ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def names_match(left: str, right: str) -> bool:
    a = normalize_org_name(left)
    b = normalize_org_name(right)
    if not a or not b:
        return False
    if a == b:
        return True
    a_tokens = set(a.split())
    b_tokens = set(b.split())
    small, large = (a_tokens, b_tokens) if len(a_tokens) <= len(b_tokens) else (b_tokens, a_tokens)
    return small <= large and min(len(a), len(b)) >= 3


def ats_from_url(url: str) -> tuple[str, str] | None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.username:
        return None
    host = (parsed.hostname or "").lower()
    parts = [part for part in parsed.path.split("/") if part]
    provider = None
    token = None
    if host in {"boards.greenhouse.io", "job-boards.greenhouse.io"} and parts:
        provider, token = "greenhouse", parts[0]
    elif host == "boards-api.greenhouse.io" and len(parts) >= 3 and parts[:2] == ["v1", "boards"]:
        provider, token = "greenhouse", parts[2]
    elif host == "jobs.lever.co" and parts:
        provider, token = "lever", parts[0]
    elif host == "api.lever.co" and len(parts) >= 3 and parts[:2] == ["v0", "postings"]:
        provider, token = "lever", parts[2]
    elif host == "jobs.ashbyhq.com" and parts:
        provider, token = "ashby", parts[0]
    elif host == "api.ashbyhq.com" and "job-board" in parts:
        index = parts.index("job-board")
        if index + 1 < len(parts):
            provider, token = "ashby", parts[index + 1]
    elif host in {"jobs.smartrecruiters.com", "careers.smartrecruiters.com"} and parts:
        provider, token = "smartrecruiters", parts[0]
    elif host == "api.smartrecruiters.com" and len(parts) >= 3 and parts[:2] == ["v1", "companies"]:
        query = urllib.parse.parse_qs(parsed.query)
        destination = (query.get("destination") or ["PUBLIC"])[0]
        if destination != "PUBLIC":
            return None
        provider, token = "smartrecruiters", parts[2]
    elif host == "apply.workable.com" and parts and parts[0] not in {"api", "j"}:
        provider, token = "workable", parts[0]
    elif host == "apply.workable.com" and len(parts) >= 5 and parts[:4] == ["api", "v1", "widget", "accounts"]:
        provider, token = "workable", parts[4]
    if provider and token and slug_ok(token):
        return provider, token
    return None


def extract_ats_references(html: str) -> list[tuple[str, str]]:
    """Read ATS board URLs from a career page. A token is not guessed from a company name."""
    found: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for match in re.findall(r"https://[^\s\"'<>]+", html or "", flags=re.I):
        parsed = ats_from_url(match.rstrip(").,;]"))
        if parsed and parsed not in seen:
            seen.add(parsed)
            found.append(parsed)
    return found


def linked_board_acceptable(org_name: str, provider: str, via: str, api_name: str | None, list_ok: bool) -> bool:
    """A career-page redirect may rename a company. A linked board must name that company, except Lever and Ashby payloads that contain no name."""
    if not list_ok or provider not in {"greenhouse", "lever", "ashby", "smartrecruiters", "workable"}:
        return False
    if via == "redirect":
        return True
    if via != "link":
        return False
    named = api_name.strip() if isinstance(api_name, str) else ""
    if provider in {"lever", "ashby"} and not named:
        return True
    return bool(named) and normalize_org_name(org_name) == normalize_org_name(named)


def careers_url_for(provider: str, token: str) -> str:
    if provider == "greenhouse":
        return f"https://boards.greenhouse.io/{token}"
    if provider == "lever":
        return f"https://jobs.lever.co/{token}"
    if provider == "ashby":
        return f"https://jobs.ashbyhq.com/{token}"
    if provider == "smartrecruiters":
        return f"https://careers.smartrecruiters.com/{token}"
    if provider == "workable":
        return f"https://apply.workable.com/{token}"
    raise KeyError(provider)


def hiring_label(openings: int | None, health: str) -> str:
    if health == "down":
        return "source_temporarily_unavailable"
    if openings is None:
        return "hiring_status_unknown"
    if openings > 0:
        return "active_hiring_confirmed"
    return "no_active_openings_detected"


def host_allowed(hostname: str | None) -> bool:
    host = (hostname or "").lower().rstrip(".")
    if not host or host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        return False
    if host in {"metadata.google.internal", "metadata.google.com"}:
        return False
    return True


def _robots_star_disallows(robots_text: str) -> list[str]:
    """Disallow prefixes for User-agent: *. Other agents are ignored."""
    agents: list[str] = []
    disallows: list[str] = []
    in_rules = False
    groups: list[tuple[list[str], list[str]]] = []

    def flush() -> None:
        nonlocal agents, disallows, in_rules
        if agents:
            groups.append((agents, disallows))
        agents = []
        disallows = []
        in_rules = False

    for raw in (robots_text or "").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        key, value = line.split(":", 1)
        key = key.strip().lower()
        value = value.strip()
        if key == "user-agent":
            if in_rules:
                flush()
            agents.append(value.lower())
            continue
        if key == "disallow":
            in_rules = True
            rule = value[:-1] if value.endswith("*") else value
            disallows.append(rule)
            continue
        if key in {"allow", "sitemap", "crawl-delay"}:
            in_rules = True
    flush()
    prefixes: list[str] = []
    for group_agents, group_disallows in groups:
        if "*" not in group_agents:
            continue
        for rule in group_disallows:
            if rule.startswith("/"):
                prefixes.append(rule)
    return prefixes


def robots_allows(robots_text: str, path: str) -> bool:
    """True when User-agent: * does not Disallow this path.

    An empty Disallow allows that path. Disallow: / blocks every path.
    A missing or empty robots file allows the path.
    """
    target = path if path.startswith("/") else f"/{path}"
    for prefix in _robots_star_disallows(robots_text):
        if target.startswith(prefix):
            return False
    return True


_SITEMAP_LINE = re.compile(r"(?im)^\s*sitemap:\s*(https://\S+)")
_LOC = re.compile(r"(?i)<loc>\s*(https://[^<\s]+)\s*</loc>")
_CAREER_LOC_WORDS = ("career", "job", "jobs", "join", "opening", "vacancy", "internship")


def sitemap_directives(robots_text: str, limit: int = 1) -> list[str]:
    """Return at most `limit` Sitemap URLs. The caller fetches only the first."""
    found: list[str] = []
    for match in _SITEMAP_LINE.findall(robots_text or ""):
        url = match.strip()
        if url not in found:
            found.append(url)
        if len(found) >= limit:
            break
    return found


def sitemap_locs(xml: str, limit: int = 40) -> list[str]:
    found: list[str] = []
    for match in _LOC.findall(xml or ""):
        url = match.strip()
        if url not in found:
            found.append(url)
        if len(found) >= limit:
            break
    return found


def sitemap_is_index(xml: str) -> bool:
    return "<sitemapindex" in (xml or "").lower()


def choose_child_sitemap(locs: list[str]) -> str | None:
    """One child sitemap. Prefer a career or job sitemap and ignore the rest."""
    https = [loc for loc in locs if loc.lower().startswith("https://")]
    for loc in https:
        lowered = loc.lower()
        if any(word in lowered for word in ("career", "/job", "jobs")):
            return loc
    return https[0] if https else None


def career_page_locs(locs: list[str], hostname: str, limit: int = 4) -> list[str]:
    """Same-host career or job pages. XML sitemap files are not pages."""
    host = (hostname or "").lower()
    pages: list[str] = []
    for loc in locs:
        parsed = urllib.parse.urlparse(loc)
        if parsed.scheme != "https" or (parsed.hostname or "").lower() != host:
            continue
        if parsed.path.lower().endswith(".xml"):
            continue
        if any(word in parsed.path.lower() for word in _CAREER_LOC_WORDS):
            pages.append(loc)
        if len(pages) >= limit:
            break
    return pages
