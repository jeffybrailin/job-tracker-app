"""Permitted and refused opportunity sources.

An aggregator is not an employer. A feed is stored only when the application
URL is the employer's own page or a documented public ATS. Checked 2026-12-28.
"""

from __future__ import annotations

import urllib.parse

REFUSED_AGGREGATORS = {
    "remotive": (
        "Public API is for sharing Remotive listings. Terms require a link back to the Remotive URL "
        "and forbid submitting Remotive jobs to third-party sites. The url field is a remotive.com page, "
        "not the employer application URL. Listings are delayed 24 hours. "
        "https://github.com/remotive-com/remote-jobs-api"
    ),
    "jobicy": (
        "Public Jobs API url is a jobicy.com listing. Direct ATS application URLs require a paid "
        "commercial key. No commercial key is configured. https://jobicy.com/jobs-rss-feed"
    ),
    "arbeitnow": (
        "The public board returns arbeitnow.com listing URLs. No terms page was found that permits "
        "storing those copies as employer applications. https://www.arbeitnow.com/api/job-board-api"
    ),
    "adzuna": (
        "The API requires an application key. No Adzuna credential is configured, and a new key was not created."
    ),
    "startup.jobs": (
        "Syndication requires a canonical link back to Startup Jobs. That URL is not the employer application URL."
    ),
    "linkedin": "LinkedIn is not an employer board. Listings are not scraped.",
    "naukri": "Naukri is not an employer board. Listings are not scraped.",
    "yc-oss": "The unofficial YC dump is not an employer board and is not used.",
}

_HOSTS = (
    ("remotive.com", "remotive"),
    ("jobicy.com", "jobicy"),
    ("arbeitnow.com", "arbeitnow"),
    ("adzuna.co.uk", "adzuna"),
    ("adzuna.com", "adzuna"),
    ("startup.jobs", "startup.jobs"),
    ("linkedin.com", "linkedin"),
    ("naukri.com", "naukri"),
)


def aggregator_block(url: str) -> str | None:
    """Return the refusal reason when this URL is a known aggregator, else None."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or not host:
        return None
    for suffix, name in _HOSTS:
        if host == suffix or host.endswith("." + suffix):
            return REFUSED_AGGREGATORS[name]
    return None


def removal_blocked(listed_count: int, previous_listed: object) -> str | None:
    """Skip removals when a complete list shrinks too far to trust.

    A drop of 50 or fewer ids, or a board that stays at least half its previous
    listed count, is still applied. Empty and incomplete lists are refused by
    missing_listing_ids before this runs.
    """
    if isinstance(previous_listed, bool) or not isinstance(previous_listed, int):
        return None
    if previous_listed < 80 or listed_count >= previous_listed:
        return None
    if listed_count * 2 >= previous_listed:
        return None
    if previous_listed - listed_count <= 50:
        return None
    return "suspicious_shrink"
