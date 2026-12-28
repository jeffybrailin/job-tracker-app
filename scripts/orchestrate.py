"""Local ingestion pipeline.

Default mode is --plan: commands are printed and nothing runs.
--dry-run executes read-only evaluation. --apply is the only mode that may
omit --dry-run on writer commands. Nested writers also see
GROW_TRACK_PIPELINE_MODE and refuse writes unless that value is apply.

workflow_dispatch on this branch is not a production release. Writer workflows
block unless repository variables and the default branch allow them.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import uuid
from pathlib import Path

from ingest.pipeline import STAGES, dedup_report, resolve_mode, stage_commands

ROOT = Path(__file__).resolve().parents[1]
LOCK = Path(__file__).resolve().parent / ".ingest.lock"
CHECKPOINT = Path(__file__).resolve().parent / ".orchestrate-checkpoint.json"


def stage_plan(selected: str, completed: list[str], resume: bool) -> list[str]:
    if selected:
        return [selected] if selected in STAGES else []
    done = set(completed) if resume else set()
    return [stage for stage in STAGES if stage not in done]


def pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        import ctypes

        handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
        if handle:
            ctypes.windll.kernel32.CloseHandle(handle)
            return True
        return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def acquire_lock(path: Path, run_id: str) -> int:
    payload = json.dumps({"pid": os.getpid(), "run_id": run_id, "started": time.time()}).encode("ascii")
    for _ in range(2):
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            if not _steal_stale_lock(path):
                raise SystemExit(2)
            continue
        os.write(fd, payload)
        return fd
    raise SystemExit(2)


def _steal_stale_lock(path: Path) -> bool:
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return False
    pid = 0
    try:
        parsed = json.loads(raw)
        pid = int(parsed.get("pid") or 0)
    except (json.JSONDecodeError, TypeError, ValueError):
        pid = int(raw.strip() or "0") if raw.strip().isdigit() else 0
    if pid_alive(pid):
        print("ingestion lock is held; another run is still going", file=sys.stderr)
        return False
    try:
        path.unlink()
    except OSError:
        return False
    return True


def release_lock(fd: int, path: Path) -> None:
    try:
        os.close(fd)
    finally:
        path.unlink(missing_ok=True)


def load_checkpoint(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return payload if isinstance(payload, dict) else {}


def save_checkpoint(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(payload, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def default_runner(command: list[str], env: dict[str, str]) -> tuple[int, str]:
    completed = subprocess.run(
        [sys.executable, *command],
        cwd=ROOT,
        env=env,
        check=False,
        capture_output=True,
        text=True,
    )
    if completed.stdout:
        sys.stdout.write(completed.stdout)
    if completed.stderr:
        sys.stderr.write(completed.stderr)
    tail = (completed.stdout or "")[-400:]
    return completed.returncode, tail


def read_only_count(url: str, key: str, filters: str) -> int:
    import urllib.request

    endpoint = url.rstrip("/") + "/rest/v1/jobs?select=id&limit=1" + filters
    request = urllib.request.Request(
        endpoint,
        method="GET",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Accept": "application/json",
            "Prefer": "count=exact",
            "Range": "0-0",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        header = response.headers.get("Content-Range", "")
        response.read()
    total = header.split("/")[-1]
    if not total.isdigit():
        raise RuntimeError("content range missing")
    return int(total)


def live_metrics() -> dict:
    from fetch_jobs import credentials, load_dotenv

    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    url, key = credentials()
    return {
        "stored": read_only_count(url, key, ""),
        "upcoming_listing_status": read_only_count(url, key, "&listing_status=eq.upcoming"),
        "writes": 0,
    }


def _stage_record(stage: str, status: str, executed: bool, commands: list[list[str]], started: float, **detail) -> dict:
    record = {
        "stage": stage,
        "status": status,
        "executed": executed,
        "commands": [" ".join(command) for command in commands],
        "duration_seconds": round(time.monotonic() - started, 3),
    }
    record.update(detail)
    return record


def run_stage(stage: str, mode: str, runner, metrics, dedup_rows) -> dict:
    started = time.monotonic()
    commands = stage_commands(stage, mode)
    if mode == "plan":
        return _stage_record(stage, "planned", False, commands, started)
    env = os.environ.copy()
    env["GROW_TRACK_PIPELINE_MODE"] = mode
    if stage in {"discovery", "ingestion", "verification"}:
        codes = []
        tails = []
        for command in commands:
            code, tail = runner(command, env)
            codes.append(code)
            tails.append(tail)
            if code != 0:
                return _stage_record(stage, "failed", True, commands, started, exit_codes=codes, output_tail=tails)
        return _stage_record(stage, "ok", True, commands, started, exit_codes=codes)
    if stage == "dedup":
        if dedup_rows is None:
            return _stage_record(
                stage,
                "skipped",
                False,
                [],
                started,
                reason="dry-run ingestion does not return row bodies; duplicate statistics need a supplied sample",
            )
        report = dedup_report(dedup_rows)
        return _stage_record(stage, "ok", True, [], started, dedup=report)
    if stage == "metrics":
        try:
            counts = metrics() if metrics else live_metrics()
        except Exception as error:
            return _stage_record(stage, "failed", True, [], started, error=error.__class__.__name__)
        if not isinstance(counts, dict) or "stored" not in counts:
            return _stage_record(stage, "failed", True, [], started, error="metrics missing stored count")
        return _stage_record(stage, "ok", True, [], started, metrics=counts)
    return _stage_record(stage, "failed", False, [], started, error="unknown stage")


def main(argv: list[str] | None = None, runner=None, metrics=None, dedup_rows=None, lock_path: Path | None = None, checkpoint_path: Path | None = None) -> int:
    parser = argparse.ArgumentParser(description="Plan, evaluate, or apply discovery, ingestion, dedup, verification, and metrics.")
    parser.add_argument("--plan", action="store_true", help="Print commands. Do not run them.")
    parser.add_argument("--dry-run", action="store_true", help="Evaluate without database writes.")
    parser.add_argument("--apply", action="store_true", help="Run writer commands. Required before a mutation.")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--stage", choices=STAGES, default="")
    args = parser.parse_args(argv)
    try:
        mode = resolve_mode(args.plan, args.dry_run, args.apply)
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 2
    lock = lock_path or LOCK
    checkpoint = checkpoint_path or CHECKPOINT
    previous = load_checkpoint(checkpoint) if args.resume else {}
    if args.resume and previous.get("mode") not in {mode, None}:
        print("resume mode does not match the checkpoint", file=sys.stderr)
        return 2
    if args.resume and not previous:
        print("no checkpoint to resume", file=sys.stderr)
        return 2
    completed = [item for item in previous.get("completed", []) if item in STAGES] if args.resume else []
    plan = stage_plan(args.stage, completed, args.resume and not args.stage)
    if args.stage and not plan:
        print("unknown stage", file=sys.stderr)
        return 2
    run_id = str(previous.get("run_id") or uuid.uuid4().hex)
    state = {"run_id": run_id, "mode": mode, "completed": completed, "stages": list(previous.get("stages") or [])}
    execute = runner or default_runner
    fd = acquire_lock(lock, run_id)
    summaries = []
    code = 0
    started = time.monotonic()
    try:
        for stage in plan:
            result = run_stage(stage, mode, execute, metrics, dedup_rows)
            summaries.append(result)
            state["stages"].append({"stage": stage, "status": result["status"]})
            if result["status"] == "failed":
                code = 1
                if mode != "plan":
                    save_checkpoint(checkpoint, state)
                break
            if mode != "plan" and not args.stage and result["status"] == "ok":
                completed.append(stage)
                state["completed"] = completed
                save_checkpoint(checkpoint, state)
    finally:
        release_lock(fd, lock)
    executed = [item["stage"] for item in summaries if item["executed"] and item["status"] == "ok"]
    skipped = [item["stage"] for item in summaries if not item["executed"]]
    print("summary " + json.dumps({
        "mode": mode,
        "run_id": run_id,
        "stages": summaries,
        "executed": executed,
        "skipped": skipped,
        "failures": sum(1 for item in summaries if item["status"] == "failed"),
        "duration_seconds": round(time.monotonic() - started, 3),
        "concurrent_lock": "released",
    }, sort_keys=True))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
