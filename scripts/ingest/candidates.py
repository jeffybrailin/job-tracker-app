"""Persistent source-candidate registry.

A rejected URL is not fetched again until its retry date, unless the caller
supplies a different evidence token. ATS tokens are never invented here.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

REGISTRY_PATH = Path(__file__).resolve().parents[1] / "data" / "source_candidates.json"

RESULTS = {"rejected", "adapter_ready", "accepted", "failed", "skipped"}
_URL = re.compile(r"^https://[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]{8,300}$")


def load_registry(path: Path | None = None) -> dict:
    target = path or REGISTRY_PATH
    if not target.exists():
        return {"version": 1, "candidates": []}
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"version": 1, "candidates": []}
    if not isinstance(payload, dict) or not isinstance(payload.get("candidates"), list):
        return {"version": 1, "candidates": []}
    return payload


def save_registry(payload: dict, path: Path | None = None) -> None:
    target = path or REGISTRY_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(target)


def valid_official_url(url: object) -> bool:
    return isinstance(url, str) and bool(_URL.match(url)) and " " not in url


def _stamp(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    text = value.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def is_due(row: dict, now: datetime, evidence: str | None = None) -> bool:
    """Known failures stay idle until the retry date or the evidence token changes."""
    if row.get("result") == "adapter_ready" and not valid_official_url(row.get("official_url")):
        return False
    if evidence and evidence != row.get("evidence"):
        return True
    retry = _stamp(row.get("next_retry"))
    if retry is None:
        return False
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return retry <= now.astimezone(timezone.utc)


def find_candidate(payload: dict, candidate_id: str | None = None, url: str | None = None) -> dict | None:
    for row in payload.get("candidates") or []:
        if not isinstance(row, dict):
            continue
        if candidate_id and row.get("id") == candidate_id:
            return row
        if url and row.get("official_url") == url:
            return row
    return None


def upsert_candidate(payload: dict, row: dict, now: datetime) -> str:
    """Insert or refresh one candidate. A duplicate URL is not a second probe."""
    if row.get("result") not in RESULTS:
        return "invalid"
    organization = str(row.get("organization") or "").strip()
    if len(organization) < 2:
        return "invalid"
    url = row.get("official_url")
    if url is not None and not valid_official_url(url):
        return "invalid"
    candidate_id = str(row.get("id") or "").strip()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.:-]{1,80}", candidate_id):
        return "invalid"
    existing = find_candidate(payload, candidate_id, url if isinstance(url, str) else None)
    if existing and existing.get("id") != candidate_id:
        return "duplicate"
    stamp = now.astimezone(timezone.utc).date().isoformat()
    stored = {
        "id": candidate_id,
        "organization": organization[:120],
        "official_url": url,
        "source_type": str(row.get("source_type") or "unknown")[:40],
        "discovered_at": existing.get("discovered_at") if existing else stamp,
        "last_attempt": stamp,
        "result": row["result"],
        "failure_reason": (str(row.get("failure_reason"))[:400] if row.get("failure_reason") else None),
        "next_retry": row.get("next_retry") if isinstance(row.get("next_retry"), str) else None,
        "evidence": str(row.get("evidence") or "")[:80] or None,
    }
    if existing:
        existing.update(stored)
        return "updated"
    payload.setdefault("candidates", []).append(stored)
    return "added"


def discovery_plan(payload: dict, now: datetime) -> dict:
    due: list[dict] = []
    held: list[str] = []
    for row in payload.get("candidates") or []:
        if not isinstance(row, dict):
            continue
        if is_due(row, now):
            due.append(row)
        else:
            held.append(str(row.get("id") or ""))
    return {"due": due, "held": [item for item in held if item], "due_count": len(due), "held_count": len([item for item in held if item])}
