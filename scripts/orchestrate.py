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
import queue
import signal
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from ingest.pipeline import STAGES, dedup_report, resolve_mode, stage_commands

ROOT = Path(__file__).resolve().parents[1]
LOCK = Path(__file__).resolve().parent / ".ingest.lock"
CHECKPOINT = Path(__file__).resolve().parent / ".orchestrate-checkpoint.json"
TIMEOUT_CODE = 124
DEFAULT_TIMEOUTS = {
    "discover_candidates.py": 180,
    "fetch_jobs.py": 9000,
    "verify_opportunities.py": 1800,
    "refresh_hiring.py": 900,
}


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


def kill_process_tree(pid: int) -> None:
    """Stop one child and its children. The orchestrator process is not a target."""
    if pid <= 0 or pid == os.getpid():
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pid)],
            check=False,
            capture_output=True,
            text=True,
        )
        return
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return


def _timeout_seconds(command: list[str], env: dict[str, str], timeout: float | None) -> float:
    if timeout is not None and float(timeout) > 0:
        return float(timeout)
    raw = (env.get("GROW_TRACK_STAGE_TIMEOUT") or "").strip()
    try:
        if raw and float(raw) > 0:
            return float(raw)
    except ValueError:
        pass
    for part in command:
        name = Path(part).name
        if name in DEFAULT_TIMEOUTS:
            return float(DEFAULT_TIMEOUTS[name])
    return 600.0


def _retry_budget(env: dict[str, str], retries: int | None) -> int:
    if retries is not None:
        return max(0, int(retries))
    raw = (env.get("GROW_TRACK_COMMAND_RETRIES") or "1").strip()
    try:
        return max(0, int(raw))
    except ValueError:
        return 1


def _progress_seconds(env: dict[str, str]) -> float:
    raw = (env.get("GROW_TRACK_PROGRESS_SECONDS") or "45").strip()
    try:
        return max(0.2, float(raw))
    except ValueError:
        return 45.0


def _parse_dedup_row(line: str) -> dict | None:
    if not line.startswith("dedup-row "):
        return None
    try:
        payload = json.loads(line[len("dedup-row "):])
    except json.JSONDecodeError:
        return None
    if not isinstance(payload, dict) or not payload.get("external_id"):
        return None
    return payload


def _stream_once(command: list[str], env: dict[str, str], timeout: float) -> tuple[int, str, list[dict]]:
    child_env = dict(env)
    child_env["PYTHONUNBUFFERED"] = "1"
    process = subprocess.Popen(
        [sys.executable, *command],
        cwd=ROOT,
        env=child_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
    )
    lines: list[str] = []
    rows: list[dict] = []
    events: queue.Queue = queue.Queue()

    def read_output() -> None:
        stream = process.stdout
        if stream is None:
            events.put(None)
            return
        try:
            for line in stream:
                events.put(line)
        finally:
            events.put(None)

    thread = threading.Thread(target=read_output, daemon=True)
    thread.start()
    started = time.monotonic()
    last_progress = started
    timed_out = False
    finished = False
    while not finished:
        try:
            item = events.get(timeout=0.5)
        except queue.Empty:
            elapsed = time.monotonic() - started
            if elapsed > timeout:
                timed_out = True
                kill_process_tree(process.pid)
                break
            if time.monotonic() - last_progress >= _progress_seconds(env):
                print(f"progress elapsed={int(elapsed)} lines={len(lines)} rows={len(rows)}", flush=True)
                last_progress = time.monotonic()
            continue
        if item is None:
            finished = True
            break
        text = str(item)
        row = _parse_dedup_row(text.strip())
        if row:
            rows.append(row)
            continue
        sys.stdout.write(text)
        sys.stdout.flush()
        lines.append(text)
        if len(lines) > 40:
            del lines[:-40]
    if not timed_out and time.monotonic() - started > timeout and process.poll() is None:
        timed_out = True
        kill_process_tree(process.pid)
    if process.poll() is None:
        kill_process_tree(process.pid)
    try:
        process.wait(timeout=15)
    except subprocess.TimeoutExpired:
        kill_process_tree(process.pid)
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
    if process.stdout and not process.stdout.closed:
        process.stdout.close()
    code = TIMEOUT_CODE if timed_out else (process.returncode if process.returncode is not None else 1)
    return code, "".join(lines)[-400:], rows


def default_runner(command: list[str], env: dict[str, str], timeout: float | None = None, retries: int | None = None) -> tuple[int, str, list[dict]]:
    """Stream one command. A timeout is not retried. Other failures retry with a short backoff."""
    limit = _timeout_seconds(command, env, timeout)
    budget = _retry_budget(env, retries)
    code, tail, rows = 1, "", []
    for attempt in range(budget + 1):
        code, tail, rows = _stream_once(command, env, limit)
        if code == 0 or code == TIMEOUT_CODE or attempt >= budget:
            return code, tail, rows
        delay = min(8, 2 ** attempt)
        print(f"retry attempt={attempt + 1} exit={code} backoff={delay}", flush=True)
        time.sleep(delay)
    return code, tail, rows


def coverage_tally(rows: list[dict]) -> dict:
    countries: dict[str, int] = {}
    kinds: dict[str, int] = {}
    providers: dict[str, int] = {}
    for row in rows:
        country = str(row.get("country") or "unknown")
        kind = str(row.get("opportunity_type") or "unknown")
        provider = str(row.get("provider") or "unknown")
        countries[country] = countries.get(country, 0) + 1
        kinds[kind] = kinds.get(kind, 0) + 1
        providers[provider] = providers.get(provider, 0) + 1
    return {"rows": len(rows), "countries": countries, "opportunity_types": kinds, "providers": providers}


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


def _runner_outcome(outcome) -> tuple[int, str, list[dict], bool]:
    if not isinstance(outcome, tuple) or len(outcome) < 2:
        raise RuntimeError("runner result")
    code = int(outcome[0])
    tail = str(outcome[1] or "")
    collected = len(outcome) >= 3
    rows = outcome[2] if collected else []
    if not isinstance(rows, list):
        rows = []
    return code, tail, rows, collected


def run_stage(stage: str, mode: str, runner, metrics, dedup_rows, prior_rows=None, stage_timeout: float = 0, retries: int | None = None) -> dict:
    started = time.monotonic()
    commands = stage_commands(stage, mode)
    if mode == "plan":
        return _stage_record(stage, "planned", False, commands, started)
    env = os.environ.copy()
    env["GROW_TRACK_PIPELINE_MODE"] = mode
    if stage_timeout and stage_timeout > 0:
        env["GROW_TRACK_STAGE_TIMEOUT"] = str(stage_timeout)
    if retries is not None:
        env["GROW_TRACK_COMMAND_RETRIES"] = str(retries)
    if stage in {"discovery", "ingestion", "verification"}:
        codes = []
        tails = []
        gathered: list[dict] = []
        collected = False
        for command in commands:
            code, tail, rows, saw_rows = _runner_outcome(runner(command, env))
            codes.append(code)
            tails.append(tail)
            if saw_rows:
                collected = True
                gathered.extend(rows)
            if code != 0:
                record = _stage_record(stage, "failed", True, commands, started, exit_codes=codes, output_tail=tails)
                if stage == "ingestion" and collected:
                    record["collected_rows"] = gathered
                return record
        record = _stage_record(stage, "ok", True, commands, started, exit_codes=codes)
        if stage == "ingestion" and collected:
            record["collected_rows"] = gathered
            record["row_tally"] = coverage_tally(gathered)
        return record
    if stage == "dedup":
        rows = dedup_rows if dedup_rows is not None else prior_rows
        if rows is None:
            return _stage_record(
                stage,
                "skipped",
                False,
                [],
                started,
                reason="dry-run ingestion does not return row bodies; duplicate statistics need a supplied sample",
            )
        if len(rows) == 0:
            return _stage_record(
                stage,
                "skipped",
                False,
                [],
                started,
                reason="ingestion emitted no dedup-row lines",
            )
        report = dedup_report(rows)
        return _stage_record(stage, "ok", True, [], started, dedup=report, coverage=coverage_tally(rows))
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
    parser.add_argument("--stage-timeout", type=float, default=0, help="Seconds for every stage. 0 uses the per-command default.")
    parser.add_argument("--retries", type=int, default=None, help="Extra attempts after a non-timeout failure. Timeouts are not retried.")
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
    prior_rows = None
    try:
        for stage in plan:
            result = run_stage(
                stage,
                mode,
                execute,
                metrics,
                dedup_rows,
                prior_rows,
                stage_timeout=args.stage_timeout,
                retries=args.retries,
            )
            held = result.pop("collected_rows", None)
            if held is not None:
                prior_rows = held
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
