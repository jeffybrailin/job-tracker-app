"""Local ingestion pipeline.

Order: discovery, ingestion, deduplication, verification, metrics.
A lock file stops a second writer from starting. GitHub schedules run only on
the default branch, so this command is the feature-branch path. It does not
merge, deploy, or add a production cron.

workflow_dispatch on this branch can run the existing writer workflows, and
those workflows use the shared Supabase project. Leave them undispatched until
a merge is approved. A manual dispatch is not a production release.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

STAGES = ("discovery", "ingestion", "dedup", "verification", "metrics")
ROOT = Path(__file__).resolve().parents[1]
LOCK = Path(__file__).resolve().parent / ".ingest.lock"
CHECKPOINT = Path(__file__).resolve().parent / ".orchestrate-checkpoint.json"


def stage_plan(selected: str, completed: list[str], resume: bool) -> list[str]:
    if selected:
        return [selected] if selected in STAGES else []
    done = set(completed) if resume else set()
    return [stage for stage in STAGES if stage not in done]


def acquire_lock(path: Path) -> int:
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise SystemExit("ingestion lock is held; another run is still going")
    os.write(fd, str(os.getpid()).encode("ascii"))
    return fd


def release_lock(fd: int, path: Path) -> None:
    try:
        os.close(fd)
    finally:
        path.unlink(missing_ok=True)


def load_checkpoint(path: Path) -> list[str]:
    if not path.exists():
        return []
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    completed = payload.get("completed") if isinstance(payload, dict) else None
    if not isinstance(completed, list):
        return []
    return [item for item in completed if item in STAGES]


def save_checkpoint(path: Path, completed: list[str]) -> None:
    path.write_text(json.dumps({"completed": completed}, sort_keys=True) + "\n", encoding="utf-8")


def _run(args: list[str], dry_run: bool) -> tuple[int, str]:
    if dry_run:
        return 0, "dry-run"
    completed = subprocess.run([sys.executable, *args], cwd=ROOT, check=False)
    return completed.returncode, "ran"


def run_stage(stage: str, dry_run: bool) -> dict:
    started = time.monotonic()
    if stage == "discovery":
        code, mode = _run(["scripts/discover_candidates.py", "--dry-run"], False)
    elif stage == "ingestion":
        code, mode = _run(["scripts/fetch_jobs.py", "--kind", "boards", "--due", "--dry-run"], dry_run)
        if code == 0 and not dry_run:
            code, mode = _run(["scripts/fetch_jobs.py", "--kind", "research", "--due"], False)
    elif stage == "dedup":
        code, mode = (0, "dry-run" if dry_run else "inside-ingestion")
    elif stage == "verification":
        command = ["scripts/verify_opportunities.py", "--priority", "freshness", "--limit", "80", "--workers", "2"]
        if dry_run:
            command.append("--dry-run")
        code, mode = _run(command, False)
    elif stage == "metrics":
        code, mode = (0, "dry-run" if dry_run else "print-only")
    else:
        code, mode = (2, "unknown")
    return {
        "stage": stage,
        "status": "ok" if code == 0 else "failed",
        "mode": mode,
        "duration_seconds": round(time.monotonic() - started, 3),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run discovery, ingestion, deduplication, verification, and metrics.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--stage", choices=STAGES, default="")
    args = parser.parse_args(argv)
    completed = load_checkpoint(CHECKPOINT) if args.resume and not args.dry_run else []
    plan = stage_plan(args.stage, completed, args.resume)
    if args.stage and not plan:
        print("unknown stage")
        return 2
    fd = acquire_lock(LOCK)
    summaries = []
    code = 0
    started = time.monotonic()
    try:
        for stage in plan:
            if stage == "ingestion" and args.dry_run:
                summaries.append({"stage": stage, "status": "ok", "mode": "dry-run", "duration_seconds": 0})
                continue
            if stage == "verification" and args.dry_run:
                summaries.append({"stage": stage, "status": "ok", "mode": "dry-run", "duration_seconds": 0})
                continue
            if stage == "metrics":
                summaries.append({
                    "stage": stage,
                    "status": "ok",
                    "mode": "dry-run" if args.dry_run else "not-a-count",
                    "duration_seconds": 0,
                    "note": "Hosted counts are read with a separate SQL query. This stage does not invent them.",
                })
                if not args.dry_run and not args.stage:
                    completed.append(stage)
                    save_checkpoint(CHECKPOINT, completed)
                continue
            result = run_stage(stage, args.dry_run)
            summaries.append(result)
            if result["status"] != "ok":
                code = 1
                break
            if not args.dry_run and not args.stage:
                completed.append(stage)
                save_checkpoint(CHECKPOINT, completed)
    finally:
        release_lock(fd, LOCK)
    print("summary " + json.dumps({
        "stages": summaries,
        "failures": sum(1 for item in summaries if item["status"] != "ok"),
        "duration_seconds": round(time.monotonic() - started, 3),
        "concurrent_lock": "released",
    }, sort_keys=True))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
