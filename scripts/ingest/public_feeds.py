"""Parsers for documented public career feeds.

These functions do not choose a company slug. The caller passes a URL that was
already found on an official page. Workday and Zoho Recruit are not parsed:
Workday CXS is not a documented free reuse API, and Zoho Recruit requires OAuth.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET

from ingest.registry import slug_ok

_RECRUITEE = re.compile(r"^https://([a-z0-9-]{2,80})\.recruitee\.com/api/offers/?$")
_PERSONIO = re.compile(r"^https://([a-z0-9-]{2,80})\.jobs\.personio\.de/xml/?$")
_TEAMTAILOR = re.compile(r"^https://([a-z0-9-]{2,80})\.teamtailor\.com/jobs\.rss$")


def public_feed_kind(url: str) -> tuple[str, str] | None:
    """Return (provider, token) only for a full documented feed URL."""
    for provider, pattern in (
        ("recruitee", _RECRUITEE),
        ("personio", _PERSONIO),
        ("teamtailor", _TEAMTAILOR),
    ):
        match = pattern.match(url or "")
        if match and slug_ok(match.group(1)):
            return provider, match.group(1)
    return None


def recruitee_titles(payload: object) -> list[dict]:
    if not isinstance(payload, dict) or not isinstance(payload.get("offers"), list):
        return []
    rows = []
    for offer in payload["offers"]:
        if not isinstance(offer, dict):
            continue
        title = str(offer.get("title") or "").strip()
        link = str(offer.get("careers_url") or "")
        if not title or not link.startswith("https://"):
            continue
        rows.append({"title": title[:180], "apply_url": link, "provider": "recruitee"})
    return rows


def personio_titles(xml_text: str) -> list[dict]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    if root.tag != "workzag-jobs":
        return []
    rows = []
    for position in root.findall("position"):
        title = (position.findtext("name") or "").strip()
        link = (position.findtext("jobDescriptions/jobDescription/url") or position.findtext("url") or "").strip()
        if not title or not link.startswith("https://"):
            continue
        rows.append({"title": title[:180], "apply_url": link, "provider": "personio"})
    return rows


def teamtailor_titles(xml_text: str) -> list[dict]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    rows = []
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if not title or not link.startswith("https://"):
            continue
        rows.append({"title": title[:180], "apply_url": link, "provider": "teamtailor"})
    return rows
