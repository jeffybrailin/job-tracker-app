"""Deadlines for one ingestion process.

A cancelled run leaves source_runs.status = running. Recovery marks that row
failed and keeps its checkpoint. It does not restore, close, or delete listings.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

HEARTBEAT_STALE = timedelta(seconds=120)
DEFAULT_BUDGET_SECONDS = 78 * 60
DEFAULT_SOURCE_SECONDS = 50 * 60


class SourceBudgetExceeded(Exception):
    """Stop this source before the host kills the process."""


def positive_seconds(env: dict[str, str], name: str, default: int) -> int:
    raw = str(env.get(name, "")).strip()
    try:
        value = int(raw) if raw else default
    except ValueError:
        value = default
    return max(30, value)


def heartbeat_live(checkpoint: object, now: datetime, stale: timedelta = HEARTBEAT_STALE) -> bool:
    """True only when this process, or another live one, wrote a recent heartbeat."""
    if not isinstance(checkpoint, dict):
        return False
    beat = checkpoint.get("heartbeat")
    if not isinstance(beat, str) or not beat.strip():
        return False
    try:
        parsed = datetime.fromisoformat(beat.replace("Z", "+00:00"))
    except ValueError:
        return False
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now - parsed <= stale


def reclaim_checkpoint(existing: object) -> dict:
    """Keep resume fields. Drop the heartbeat so the row is not treated as live."""
    checkpoint = dict(existing) if isinstance(existing, dict) else {}
    checkpoint.pop("heartbeat", None)
    checkpoint["interrupted"] = True
    return checkpoint


def interrupted_run_body(existing: object, now: datetime) -> dict:
    """source_runs patch only. Callers must not send this body to the jobs table."""
    moment = now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
    return {
        "status": "failed",
        "finished_at": moment.isoformat(),
        "error": "interrupted",
        "checkpoint": reclaim_checkpoint(existing),
    }
