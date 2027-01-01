"""Orchestrator regressions. Mutation checks use MemoryDB, never the hosted database."""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import time

import discover_candidates
import fetch_jobs
import reminder_schedule
import verify_opportunities
import writer_gate
from ingest.pipeline import demonstrate_isolated, stage_commands
from orchestrate import default_runner, load_checkpoint, main, save_checkpoint


def _paths(directory: str) -> tuple[Path, Path]:
    base = Path(directory)
    return base / "lock", base / "checkpoint.json"


class OrchestrateTests(unittest.TestCase):
    def test_default_plan_does_not_execute_and_is_not_success(self):
        calls = []

        def runner(command, env):
            calls.append((command, env.get("GROW_TRACK_PIPELINE_MODE")))
            return 0, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main([], runner=runner, lock_path=lock, checkpoint_path=checkpoint)
            self.assertEqual(code, 0)
            self.assertEqual(calls, [])
            self.assertFalse(checkpoint.exists())

    def test_dry_run_evaluates_commands_and_apply_omits_dry_run_only_for_the_runner(self):
        dry_calls = []

        def dry_runner(command, env):
            dry_calls.append((list(command), env.get("GROW_TRACK_PIPELINE_MODE")))
            self.assertIn("--dry-run", command)
            self.assertNotIn("--probe", command)
            return 0, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(
                ["--dry-run", "--stage", "ingestion"],
                runner=dry_runner,
                metrics=lambda: {"stored": 3, "writes": 0},
                lock_path=lock,
                checkpoint_path=checkpoint,
            )
        self.assertEqual(code, 0)
        self.assertEqual(len(dry_calls), 2)
        self.assertEqual(dry_calls[0][1], "dry-run")
        self.assertIn("boards", dry_calls[0][0])
        self.assertIn("research", dry_calls[1][0])
        apply_calls = []

        def apply_runner(command, env):
            apply_calls.append(list(command))
            self.assertNotIn("--dry-run", command)
            self.assertEqual(env.get("GROW_TRACK_PIPELINE_MODE"), "apply")
            return 0, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(["--apply", "--stage", "ingestion"], runner=apply_runner, lock_path=lock, checkpoint_path=checkpoint)
        self.assertEqual(code, 0)
        self.assertTrue(apply_calls)
        self.assertNotIn("--probe", stage_commands("discovery", "apply")[0])
        self.assertIn("--dry-run", stage_commands("discovery", "dry-run")[0])

    def test_dedup_without_rows_is_skipped_and_metrics_failure_is_not_success(self):
        def runner(command, env):
            return 0, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run"],
                    runner=runner,
                    metrics=lambda: {"stored": 4, "writes": 0},
                    lock_path=lock,
                    checkpoint_path=checkpoint,
                )
            saved = load_checkpoint(checkpoint)
        summary = json.loads(output.getvalue().split("summary ", 1)[1])
        dedup = next(item for item in summary["stages"] if item["stage"] == "dedup")
        self.assertEqual(code, 0)
        self.assertEqual(dedup["status"], "skipped")
        self.assertNotIn("dedup", summary["executed"])
        self.assertIn("discovery", summary["executed"])
        self.assertIn("ingestion", summary["executed"])
        self.assertEqual(saved.get("completed"), ["discovery", "ingestion", "verification", "metrics"])
        self.assertNotIn("dedup", saved.get("completed"))
        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(
                ["--dry-run", "--stage", "metrics"],
                runner=runner,
                metrics=lambda: (_ for _ in ()).throw(RuntimeError("offline")),
                lock_path=lock,
                checkpoint_path=checkpoint,
            )
            saved = load_checkpoint(checkpoint)
        self.assertEqual(code, 1)
        self.assertNotIn("metrics", saved.get("completed") or [])

    def test_dedup_reports_rejected_duplicates(self):
        rows = [
            {"external_id": "greenhouse:acme:1", "apply_url": "https://boards.greenhouse.io/acme/jobs/1"},
            {"external_id": "greenhouse:acme:1", "apply_url": "https://boards.greenhouse.io/acme/jobs/1"},
        ]
        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run", "--stage", "dedup"],
                    runner=lambda command, env: (0, ""),
                    dedup_rows=rows,
                    lock_path=lock,
                    checkpoint_path=checkpoint,
                )
        summary = json.loads(output.getvalue().split("summary ", 1)[1])
        self.assertEqual(code, 0)
        self.assertEqual(summary["stages"][0]["dedup"]["rejected_duplicates"], 1)
        self.assertEqual(summary["stages"][0]["dedup"]["rejected_duplicate_id"], 1)
        self.assertIn("dedup", summary["executed"])

    def test_ingestion_rows_feed_dedup_and_an_empty_sample_stays_skipped(self):
        sample = [
            {"external_id": "greenhouse:acme:1", "apply_url": "https://boards.greenhouse.io/acme/jobs/1", "country": "India", "opportunity_type": "job", "provider": "greenhouse"},
            {"external_id": "greenhouse:acme:1", "apply_url": "https://boards.greenhouse.io/acme/jobs/1", "country": "India", "opportunity_type": "job", "provider": "greenhouse"},
        ]

        def runner(command, env):
            if "fetch_jobs.py" in command[0] and "boards" in command:
                return 0, "", list(sample)
            return 0, "", []

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run"],
                    runner=runner,
                    metrics=lambda: {"stored": 4, "writes": 0},
                    lock_path=lock,
                    checkpoint_path=checkpoint,
                )
        summary = json.loads(output.getvalue().split("summary ", 1)[1])
        dedup = next(item for item in summary["stages"] if item["stage"] == "dedup")
        self.assertEqual(code, 0)
        self.assertEqual(dedup["status"], "ok")
        self.assertEqual(dedup["dedup"]["rejected_duplicates"], 1)
        self.assertEqual(dedup["dedup"]["kept"], 1)
        self.assertIn("dedup", summary["executed"])
        self.assertNotIn("external_id", output.getvalue().split("summary ", 1)[1])
        self.assertEqual(dedup["coverage"]["countries"]["India"], 2)

        def empty_runner(command, env):
            return 0, "", []

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run", "--stage", "ingestion"],
                    runner=empty_runner,
                    lock_path=lock,
                    checkpoint_path=checkpoint,
                )
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run"],
                    runner=empty_runner,
                    metrics=lambda: {"stored": 1, "writes": 0},
                    lock_path=lock,
                    checkpoint_path=checkpoint,
                )
        summary = json.loads(output.getvalue().split("summary ", 1)[1])
        dedup = next(item for item in summary["stages"] if item["stage"] == "dedup")
        self.assertEqual(dedup["status"], "skipped")
        self.assertEqual(dedup["reason"], "ingestion emitted no dedup-row lines")
        self.assertNotIn("dedup", summary["executed"])

    def test_streaming_runner_times_out_without_a_retry(self):
        env = os.environ.copy()
        env["GROW_TRACK_PROGRESS_SECONDS"] = "0.4"
        script = (
            "import time\n"
            "print('dedup-row {\"external_id\":\"a\",\"apply_url\":\"https://example.com/a\",\"country\":\"India\",\"opportunity_type\":\"job\",\"provider\":\"greenhouse\"}', flush=True)\n"
            "time.sleep(30)\n"
        )
        started = time.monotonic()
        output = io.StringIO()
        with redirect_stdout(output):
            code, _tail, rows = default_runner(["-c", script], env, timeout=1.2, retries=3)
        self.assertEqual(code, 124)
        self.assertLess(time.monotonic() - started, 8)
        self.assertIn("progress elapsed=", output.getvalue())
        self.assertNotIn("retry attempt=", output.getvalue())
        self.assertEqual(rows[0]["external_id"], "a")

    def test_hidden_subprocess_failure_is_not_checkpointed(self):
        def runner(command, env):
            completed = subprocess.run([sys.executable, "-c", "import sys; sys.exit(5)"], check=False)
            return completed.returncode, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(["--dry-run", "--stage", "discovery"], runner=runner, lock_path=lock, checkpoint_path=checkpoint)
            saved = load_checkpoint(checkpoint)
        self.assertEqual(code, 1)
        self.assertNotIn("discovery", saved.get("completed") or [])

    def test_resume_retries_the_failed_stage_and_refuses_a_mode_change(self):
        calls = []

        def runner(command, env):
            calls.append(command[0])
            if "fetch_jobs.py" in command[0] and "research" in command:
                return 7, "research failed"
            return 0, ""

        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(["--dry-run"], runner=runner, metrics=lambda: {"stored": 1, "writes": 0}, lock_path=lock, checkpoint_path=checkpoint)
            saved = load_checkpoint(checkpoint)
            self.assertEqual(code, 1)
            self.assertEqual(saved.get("completed"), ["discovery"])
            run_id = saved["run_id"]
            calls.clear()

            def resume_runner(command, env):
                calls.append(command[0])
                return 0, ""

            code = main(
                ["--dry-run", "--resume"],
                runner=resume_runner,
                metrics=lambda: {"stored": 1, "writes": 0},
                lock_path=lock,
                checkpoint_path=checkpoint,
            )
            resumed = load_checkpoint(checkpoint)
            self.assertEqual(code, 0)
            self.assertNotIn("discover_candidates.py", "".join(calls))
            self.assertEqual(resumed["run_id"], run_id)
            self.assertIn("ingestion", resumed["completed"])
            mismatch = main(["--apply", "--resume"], runner=resume_runner, lock_path=lock, checkpoint_path=checkpoint)
            self.assertEqual(mismatch, 2)

    def test_stale_lock_recovers_and_a_live_lock_blocks(self):
        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            lock.write_text(json.dumps({"pid": 2**31 - 1, "run_id": "old", "started": 0}), encoding="utf-8")
            calls = []
            code = main(["--plan"], runner=lambda command, env: calls.append(command) or (0, ""), lock_path=lock, checkpoint_path=checkpoint)
            self.assertEqual(code, 0)
            self.assertEqual(calls, [])
            lock.write_text(json.dumps({"pid": os.getpid(), "run_id": "live", "started": 0}), encoding="utf-8")
            with self.assertRaises(SystemExit) as caught:
                main(["--plan"], runner=lambda command, env: calls.append(command) or (0, ""), lock_path=lock, checkpoint_path=checkpoint)
            self.assertEqual(caught.exception.code, 2)
            self.assertEqual(calls, [])

    def test_checkpoint_round_trip_and_isolated_pipeline_facts(self):
        with tempfile.TemporaryDirectory() as directory:
            checkpoint = Path(directory) / "checkpoint.json"
            save_checkpoint(checkpoint, {"run_id": "abc", "mode": "dry-run", "completed": ["discovery"]})
            self.assertEqual(load_checkpoint(checkpoint)["run_id"], "abc")
            self.assertFalse(Path(str(checkpoint) + ".tmp").exists())
        facts = demonstrate_isolated(1_766_880_000_000)
        self.assertTrue(facts["discovered"])
        self.assertTrue(facts["normalized"])
        self.assertTrue(facts["duplicate_rejected"])
        self.assertTrue(facts["verified_open"])
        self.assertTrue(facts["updated"])
        self.assertTrue(facts["expired"])
        self.assertTrue(facts["incomplete_keeps_rows"])
        self.assertEqual(facts["dry_run_writes"], 0)
        self.assertTrue(facts["dry_run_refused"])
        self.assertGreater(facts["apply_writes"], 0)

    def test_nested_children_refuse_plan_writes_and_probe(self):
        previous = os.environ.get("GROW_TRACK_PIPELINE_MODE")
        os.environ["GROW_TRACK_PIPELINE_MODE"] = "plan"
        try:
            self.assertEqual(fetch_jobs.main([]), 0)
            self.assertEqual(verify_opportunities.main([]), 0)
            self.assertEqual(discover_candidates.main(["--probe"]), 2)
        finally:
            if previous is None:
                os.environ.pop("GROW_TRACK_PIPELINE_MODE", None)
            else:
                os.environ["GROW_TRACK_PIPELINE_MODE"] = previous

    def test_real_discovery_dry_run_subprocess(self):
        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(["--dry-run", "--stage", "discovery"], lock_path=lock, checkpoint_path=checkpoint)
        line = [item for item in output.getvalue().splitlines() if item.startswith("summary {") and "concurrent_lock" in item][-1]
        summary = json.loads(line.split("summary ", 1)[1])
        self.assertEqual(code, 0)
        self.assertEqual(summary["executed"], ["discovery"])
        self.assertEqual(summary["stages"][0]["exit_codes"], [0])
        self.assertIn("--dry-run", summary["stages"][0]["commands"][0])
        self.assertNotIn("--probe", summary["stages"][0]["commands"][0])

    def test_writer_gate_fails_closed(self):
        self.assertIn("ref", writer_gate.blocked_reasons("discovery", {}))
        self.assertIn("GROW_TRACK_WRITERS_ENABLED", writer_gate.blocked_reasons("ingestion", {
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule",
        }))
        feature = {
            "GITHUB_REF": "refs/heads/feat/grow-track-ux-foundation-20261214",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GROW_TRACK_WRITERS_ENABLED": "true",
            "GROW_TRACK_DISCOVERY_ENABLED": "true",
            "GROW_TRACK_VERIFICATION_ENABLED": "true",
        }
        self.assertIn("ref", writer_gate.blocked_reasons("discovery", feature))
        pull = {
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "pull_request",
            "GROW_TRACK_WRITERS_ENABLED": "true",
            "GROW_TRACK_DISCOVERY_ENABLED": "true",
        }
        self.assertIn("event", writer_gate.blocked_reasons("discovery", pull))
        allowed = {
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule",
            "GROW_TRACK_WRITERS_ENABLED": "true",
            "GROW_TRACK_DISCOVERY_ENABLED": "true",
            "GROW_TRACK_VERIFICATION_ENABLED": "true",
        }
        self.assertEqual(writer_gate.blocked_reasons("discovery", allowed), [])
        self.assertEqual(writer_gate.blocked_reasons("verification", allowed), [])
        self.assertIn("GROW_TRACK_INGESTION_ENABLED", writer_gate.blocked_reasons("ingestion", allowed))
        self.assertIn("GROW_TRACK_HIRING_ENABLED", writer_gate.blocked_reasons("hiring", allowed))
        verification_only = dict(allowed)
        verification_only.pop("GROW_TRACK_DISCOVERY_ENABLED")
        self.assertEqual(writer_gate.blocked_reasons("verification", verification_only), [])
        self.assertIn("GROW_TRACK_DISCOVERY_ENABLED", writer_gate.blocked_reasons("discovery", verification_only))
        self.assertIn("GROW_TRACK_INGESTION_ENABLED", writer_gate.blocked_reasons("ingestion", verification_only))
        self.assertIn("GROW_TRACK_HIRING_ENABLED", writer_gate.blocked_reasons("hiring", verification_only))
        armed = dict(allowed)
        armed["GROW_TRACK_INGESTION_ENABLED"] = "true"
        armed["GROW_TRACK_HIRING_ENABLED"] = "true"
        self.assertEqual(writer_gate.blocked_reasons("ingestion", armed), [])
        self.assertEqual(writer_gate.blocked_reasons("hiring", armed), [])
        for stage, switch in writer_gate.STAGE_SWITCH.items():
            missing = dict(armed)
            missing.pop(switch)
            self.assertIn(switch, writer_gate.blocked_reasons(stage, missing))
        missing_stage = dict(allowed)
        missing_stage["GROW_TRACK_DISCOVERY_ENABLED"] = "false"
        self.assertIn("GROW_TRACK_DISCOVERY_ENABLED", writer_gate.blocked_reasons("discovery", missing_stage))
        self.assertEqual(writer_gate.main(["--stage", "discovery"]), 3 if writer_gate.blocked_reasons("discovery") else 0)
        root = Path(__file__).resolve().parents[2] / ".github" / "workflows"
        for name in ("discover_sources.yml", "sync_jobs.yml", "sync_research.yml", "verify_opportunities.yml"):
            text = (root / name).read_text(encoding="utf-8")
            self.assertIn("intentional skip:", text)
            self.assertIn("GROW_TRACK_INGESTION_ENABLED", text)
            self.assertIn("GROW_TRACK_HIRING_ENABLED", text)
        verify = (root / "verify_opportunities.yml").read_text(encoding="utf-8")
        self.assertIn("--priority balanced", verify)
        discover = (root / "discover_sources.yml").read_text(encoding="utf-8")
        self.assertIn("--priority unchecked", discover)

    def test_reminder_schedule_stays_off_without_delivery(self):
        self.assertEqual(reminder_schedule.decision({}), (False, "disabled"))
        feature = {
            "GROW_TRACK_REMINDER_WORKER_ENABLED": "true",
            "GITHUB_REF": "refs/heads/feat/grow-track-ux-foundation-20261214",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
        }
        self.assertEqual(reminder_schedule.decision(feature), (False, "ref"))
        armed = {
            "GROW_TRACK_REMINDER_WORKER_ENABLED": "true",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule",
        }
        self.assertTrue(reminder_schedule.decision(armed)[0])
        calls = []

        class Response:
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def opener(request, timeout=20):
            calls.append((request.full_url, request.get_header("Authorization"), timeout))
            return Response()

        self.assertEqual(reminder_schedule.main([], env={}), 0)
        self.assertEqual(reminder_schedule.main([], env=armed, opener=opener), 0)
        self.assertEqual(calls, [])
        posted = dict(armed)
        posted["GROW_TRACK_APP_URL"] = "https://preview.example"
        posted["GROW_TRACK_REMINDER_WORKER_SECRET"] = "test-secret-value-16"
        self.assertEqual(reminder_schedule.main([], env=posted, opener=opener), 0)
        self.assertEqual(calls, [(
            "https://preview.example/api/agents/reminder-worker",
            "Bearer test-secret-value-16",
            20,
        )])

    def test_mutually_exclusive_modes(self):
        with tempfile.TemporaryDirectory() as directory:
            lock, checkpoint = _paths(directory)
            code = main(["--plan", "--apply"], lock_path=lock, checkpoint_path=checkpoint)
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
