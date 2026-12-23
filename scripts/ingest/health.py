"""Classify opportunity health from a completed check.

Availability and link health stay separate. A timeout, HTTP 403, HTTP 500,
or a single HTTP 404 does not mark a vacancy closed or expired.
"""

from __future__ import annotations

import re
import urllib.parse

CLOSED_PHRASE = re.compile(
    r"no longer available|no longer open|no longer accepting|position has been filled|"
    r"this job has expired|this position is closed|applications are closed|application is closed|"
    r"job is closed|posting has expired|vacancy has been filled|this job is no longer|"
    r"the position has been closed",
    re.I,
)
OPEN_PHRASE = re.compile(
    r"applications are open|applications currently open|still accepting applications|"
    r"apply for this job|submit application|apply now",
    re.I,
)
PAUSED_PHRASE = re.compile(r"applications are paused|posting is on hold|position is on hold", re.I)
CAPTCHA_PHRASE = re.compile(r"captcha|verify you are human|cf-challenge|incapsula incident|attention required", re.I)
DAY = 24 * 60 * 60


def page_asks_for_captcha(text: str) -> bool:
    return bool(CAPTCHA_PHRASE.search(text or ""))


def provider_api_url(apply_url: str) -> str | None:
    """Map a public board URL to that provider's listing API.

    A search page or a host we do not recognize returns None. The caller
    must not treat a missing API URL as a closed vacancy.
    """
    parsed = urllib.parse.urlparse(apply_url or "")
    host = (parsed.hostname or "").lower()
    parts = [part for part in parsed.path.split("/") if part]
    if not host or not parts:
        return None
    if host.endswith("greenhouse.io") and len(parts) >= 3 and parts[-2] == "jobs" and parts[-1].isdigit():
        return f"https://boards-api.greenhouse.io/v1/boards/{parts[0]}/jobs/{parts[-1]}"
    if host.endswith("lever.co") and len(parts) >= 2 and parts[0] not in {"v0", "postings"}:
        return f"https://api.lever.co/v0/postings/{parts[0]}/{parts[1]}"
    if host.endswith("ashbyhq.com") and len(parts) >= 2:
        return f"https://api.ashbyhq.com/posting-api/job-board/{parts[0]}"
    if "smartrecruiters.com" in host and len(parts) >= 2:
        return f"https://api.smartrecruiters.com/v1/companies/{parts[0]}/postings/{parts[-1]}"
    return None


def _safe_provider_part(value: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", value or ""))


def provider_target(apply_url: str, official_url: str = "", external_id: str = "") -> tuple[str | None, str | None]:
    """Return a public provider API URL and the posting id it should contain.

    Custom career domains such as instacart.careers keep the Greenhouse id in
    external_id (greenhouse:board:123), not in the page path. A part that is
    not a plain board or posting id is rejected so a stored value cannot
    change the request host.
    """
    for candidate in (apply_url or "", official_url or ""):
        mapped = provider_api_url(candidate)
        if not mapped:
            continue
        parsed = urllib.parse.urlparse(candidate)
        host = (parsed.hostname or "").lower()
        parts = [part for part in parsed.path.split("/") if part]
        posting = None
        if host.endswith("ashbyhq.com") and len(parts) >= 2:
            posting = parts[-1]
        elif host.endswith("greenhouse.io") and parts and parts[-1].isdigit():
            posting = parts[-1]
        elif host.endswith("lever.co") and len(parts) >= 2:
            posting = parts[1]
        elif "smartrecruiters.com" in host and len(parts) >= 2:
            posting = parts[-1]
        if posting and _safe_provider_part(posting):
            return mapped, posting
    kind, _, rest = (external_id or "").partition(":")
    token, separator, posting = rest.partition(":")
    if not separator or not _safe_provider_part(token) or not _safe_provider_part(posting):
        return None, None
    quoted_token = urllib.parse.quote(token, safe="")
    quoted_posting = urllib.parse.quote(posting, safe="")
    if kind == "greenhouse" and posting.isdigit():
        return f"https://boards-api.greenhouse.io/v1/boards/{quoted_token}/jobs/{quoted_posting}", posting
    if kind == "lever":
        return f"https://api.lever.co/v0/postings/{quoted_token}/{quoted_posting}", posting
    if kind == "ashby":
        return f"https://api.ashbyhq.com/posting-api/job-board/{quoted_token}", posting
    if kind == "smartrecruiters":
        return f"https://api.smartrecruiters.com/v1/companies/{quoted_token}/postings/{quoted_posting}", posting
    return None, None


def _keep(previous: str | None) -> str:
    if previous in {"open", "closing_soon", "upcoming", "paused"}:
        return previous
    return "unknown"


def _link(redirect: str, fallback: str) -> str:
    if redirect == "suspicious":
        return "suspicious_redirect"
    if redirect == "same_site":
        return "redirected"
    return fallback


def _transport_link(payload: dict, status: object, redirect: str, captcha: bool) -> str:
    if redirect == "suspicious":
        return "suspicious_redirect"
    if captcha:
        return "requires_verification"
    if payload.get("timedOut") or payload.get("networkError"):
        return "timed_out"
    if status == 404:
        return "broken"
    if status == 403:
        return "access_restricted"
    if isinstance(status, int) and status >= 500:
        return "requires_verification"
    if status in (200, 304):
        return _link(redirect, "working")
    return "requires_verification"


def classify_health(payload: dict) -> dict:
    body = payload.get("bodyText") or ""
    captcha = bool(payload.get("captcha")) or page_asks_for_captcha(body)
    previous = payload.get("previousAvailability")
    redirect = payload.get("redirect") or "none"
    status = payload.get("httpStatus")
    provider = payload.get("providerActive")
    usable = status in (200, 304) and not payload.get("timedOut") and not payload.get("networkError") and not captcha and redirect != "suspicious"
    # A live provider listing is stronger than an HTML error, a timeout, or a
    # captcha wall. Do not read closed-position phrases from those pages.
    if provider is True and not usable:
        link = _transport_link(payload, status, redirect, captcha)
        deadline = _millis(payload.get("deadline"))
        now = int(payload.get("now") or 0)
        deadline_passed = deadline is not None and deadline < now
        deadline_soon = deadline is not None and deadline >= now and deadline - now <= 14 * DAY * 1000
        if deadline_passed:
            return _result("requires_manual", link, "low", "The stored deadline has passed, and the provider still lists the posting.", "deadline_conflict", False)
        availability = "closing_soon" if deadline_soon else "open"
        return _result(availability, link, "high", "Checked against the official provider listing, which still includes this posting.", None, False)
    if payload.get("timedOut") or payload.get("networkError"):
        return _result(_keep(previous), "timed_out", "low", "Website inaccessible — availability not confirmed.", "timeout" if payload.get("timedOut") else "network", False)
    if captcha:
        return _result("requires_manual", "requires_verification", "low", "The page asked for a human check. Availability was not confirmed.", "captcha", False)
    if redirect == "suspicious":
        return _result("requires_manual", "suspicious_redirect", "low", "The application link redirected to a different site. The vacancy was not marked closed from that redirect.", "suspicious_redirect", False)
    if status == 403:
        return _result("requires_manual", "access_restricted", "low", "The site refused the check. That is not evidence the vacancy expired.", "http_403", False)
    if isinstance(status, int) and status >= 500:
        return _result(_keep(previous), "requires_verification", "low", "The site returned an error. Availability was not changed.", f"http_{status}", False)
    if status == 404:
        return _result("requires_manual", "broken", "low", "The application link returned HTTP 404. That needs a further check before the vacancy is marked closed.", "http_404", False)
    if status not in (200, 304):
        return _result("requires_manual", "requires_verification", "low", "The check did not produce a usable page. Availability was not confirmed.", "no_status" if status is None else f"http_{status}", False)

    link = _link(redirect, "working")
    if payload.get("providerActive") is False:
        return _result("requires_manual", link, "low", "The provider API did not list this posting, and that alone is not treated as a closed vacancy.", "provider_missing", False)

    closed = bool(CLOSED_PHRASE.search(body))
    open_phrase = bool(OPEN_PHRASE.search(body))
    if closed and payload.get("providerActive") is True:
        return _result("requires_manual", link, "low", "The provider still lists the posting, and the page also contains a closed-position phrase.", "conflicting_evidence", False)
    if PAUSED_PHRASE.search(body) and not closed:
        return _result("paused", link, "medium", "The page says the posting is paused or on hold.", None, True)
    if closed:
        return _result("closed", link, "high", "Application page returned a closed-position message — marked Closed.", None, True)

    deadline = _millis(payload.get("deadline"))
    now = int(payload.get("now") or 0)
    deadline_passed = deadline is not None and deadline < now
    deadline_soon = deadline is not None and deadline >= now and deadline - now <= 14 * DAY * 1000
    if deadline_passed and open_phrase:
        return _result("requires_manual", link, "low", "The stored deadline has passed, and the page still says applications are open.", "deadline_conflict", False)
    if deadline_passed and payload.get("providerActive") is True:
        return _result("requires_manual", link, "low", "The stored deadline has passed, and the provider still lists the posting.", "deadline_conflict", False)
    if deadline_passed:
        return _result("expired", link, "medium", "The verified deadline has passed and the page does not say applications are still open.", None, True)
    if payload.get("providerActive") is True or open_phrase:
        availability = "closing_soon" if deadline_soon else "open"
        evidence = (
            "Checked against the official provider listing, which still includes this posting."
            if payload.get("providerActive") is True
            else "The application page still contains an apply action. No provider API status was available."
        )
        return _result(availability, link, "high" if payload.get("providerActive") is True else "medium", evidence, None, False)
    return _result("requires_manual", link, "low", "The page loaded and did not say whether the vacancy is open or closed.", "ambiguous_page", False)


def unchanged_health(previous: str | None) -> dict:
    return _result(_keep(previous), "working", "medium", "The page has not changed since the last check.", None, False)


def _result(availability: str, link: str, confidence: str, evidence: str, failure: str | None, hide: bool) -> dict:
    return {
        "availability": availability,
        "linkHealth": link,
        "confidence": confidence,
        "evidence": evidence,
        "failure": failure,
        "hideFromActiveFeed": hide,
    }


def _millis(value: str | None) -> int | None:
    if not value:
        return None
    text = str(value).strip()
    if len(text) >= 10 and text[4] == "-" and text[7] == "-":
        year, month, day = text[:10].split("-")
        try:
            from datetime import datetime, timezone

            stamp = datetime(int(year), int(month), int(day), tzinfo=timezone.utc)
            return int(stamp.timestamp() * 1000)
        except ValueError:
            return None
    return None
