"""Pure pipeline decisions shared by the orchestrator and its tests.

Modes never invent a successful write. plan prints commands. dry-run may
evaluate read-only work. apply is the only mode whose commands omit --dry-run.
"""

from __future__ import annotations

from pathlib import Path

from ingest.health import classify_health
from ingest.normalize import classify_location, infer_type
from ingest.registry import dedupe_rows, missing_listing_ids
from ingest.source_policy import removal_blocked

STAGES = ("discovery", "ingestion", "dedup", "verification", "metrics")
WRITER_NAMES = {
    "fetch_jobs.py",
    "verify_opportunities.py",
    "discover_organizations.py",
    "refresh_hiring.py",
}


def resolve_mode(plan: bool, dry_run: bool, apply: bool) -> str:
    chosen = [name for name, flag in (("plan", plan), ("dry-run", dry_run), ("apply", apply)) if flag]
    if len(chosen) > 1:
        raise ValueError("choose only one of --plan, --dry-run, or --apply")
    return chosen[0] if chosen else "plan"


def guard_command(command: list[str], mode: str) -> list[str]:
    """A non-apply mode cannot spawn a writer without --dry-run."""
    if mode == "apply":
        return list(command)
    name = Path(command[0]).name
    if name in WRITER_NAMES and "--dry-run" not in command:
        return [*command, "--dry-run"]
    return list(command)


def stage_commands(stage: str, mode: str) -> list[list[str]]:
    if stage == "discovery":
        command = ["scripts/discover_candidates.py"]
        if mode != "apply":
            command.append("--dry-run")
        return [command]
    if stage == "ingestion":
        commands = [
            ["scripts/fetch_jobs.py", "--kind", "boards", "--due"],
            ["scripts/fetch_jobs.py", "--kind", "research", "--due"],
        ]
        return [guard_command(command, mode) for command in commands]
    if stage == "verification":
        command = [
            "scripts/verify_opportunities.py",
            "--priority",
            "freshness",
            "--limit",
            "80",
            "--workers",
            "2",
        ]
        return [guard_command(command, mode)]
    return []


def dedup_report(rows: list[dict]) -> dict:
    from ingest.registry import canonical_job_url

    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    empty = 0
    duplicate_id = 0
    duplicate_url = 0
    for row in rows:
        external_id = row.get("external_id") or ""
        apply_url = canonical_job_url(row.get("apply_url") or "")
        if not external_id or external_id in seen_ids or apply_url in seen_urls:
            if not external_id:
                empty += 1
            elif external_id in seen_ids:
                duplicate_id += 1
            else:
                duplicate_url += 1
            continue
        seen_ids.add(external_id)
        seen_urls.add(apply_url)
    kept = dedupe_rows(rows)
    return {
        "input": len(rows),
        "kept": len(kept),
        "rejected_duplicates": len(rows) - len(kept),
        "rejected_empty": empty,
        "rejected_duplicate_id": duplicate_id,
        "rejected_duplicate_url": duplicate_url,
        "executed": True,
    }


class MemoryDB:
    """Disposable store for mutation tests. dry-run cannot increment writes."""

    def __init__(self) -> None:
        self.rows: dict[str, dict] = {}
        self.writes = 0

    def upsert(self, row: dict, allow_write: bool) -> str:
        if not allow_write:
            return "refused"
        external = str(row.get("external_id") or "")
        if not external:
            return "rejected"
        self.writes += 1
        current = self.rows.get(external)
        if current == row:
            return "duplicate"
        self.rows[external] = dict(row)
        return "updated" if current else "inserted"


def normalize_posting(raw: dict) -> dict:
    title = str(raw.get("title") or "")
    facts = classify_location(str(raw.get("location") or ""))
    return {
        "external_id": str(raw.get("external_id") or ""),
        "title": title,
        "apply_url": str(raw.get("apply_url") or ""),
        "company": str(raw.get("company") or ""),
        "country": facts.get("country"),
        "city": facts.get("city"),
        "opportunity_type": infer_type(title),
        "listing_status": "open",
    }


def demonstrate_isolated(now_ms: int) -> dict:
    """Ten pipeline facts against MemoryDB. Nothing here touches a hosted database."""
    discovered = normalize_posting({
        "external_id": "greenhouse:acme:1",
        "title": "Platform Intern",
        "location": "Bengaluru, India",
        "apply_url": "https://boards.greenhouse.io/acme/jobs/1",
        "company": "Acme",
    })
    duplicate = dict(discovered)
    updated = dict(discovered)
    updated["title"] = "Platform Intern II"
    db = MemoryDB()
    stored = db.upsert(discovered, True)
    deduped = dedupe_rows([discovered, duplicate])
    verified = classify_health({
        "httpStatus": 200,
        "providerActive": True,
        "bodyText": "Apply",
        "deadline": "2027-06-01",
        "now": now_ms,
    })
    changed = db.upsert(updated, True)
    expired = classify_health({
        "httpStatus": 200,
        "bodyText": "The role description remains on the page.",
        "deadline": "2020-01-01",
        "now": now_ms,
    })
    incomplete = missing_listing_ids(["greenhouse:acme:1", "greenhouse:acme:2"], [], False)
    shrink = removal_blocked(10, 200)
    dry = MemoryDB()
    refused = dry.upsert(discovered, False)
    return {
        "discovered": stored == "inserted" and discovered["country"] == "India",
        "normalized": discovered["opportunity_type"] == "internship",
        "duplicate_rejected": len(deduped) == 1,
        "verified_open": verified["availability"] == "open",
        "updated": changed == "updated" and db.rows["greenhouse:acme:1"]["title"] == "Platform Intern II",
        "expired": expired["availability"] == "expired",
        "incomplete_keeps_rows": incomplete == [] and shrink == "suspicious_shrink",
        "dry_run_writes": dry.writes,
        "dry_run_refused": refused == "refused",
        "apply_writes": db.writes,
    }
