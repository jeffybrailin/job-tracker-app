"""Release checks that report presence, never secret values."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQUIRED_ENV = (
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
)
REMINDER_ENV = (
    "GROW_TRACK_REMINDER_WORKER_ENABLED",
    "GROW_TRACK_REMINDER_WORKER_SECRET",
    "GROW_TRACK_APP_URL",
    "RESEND_API_KEY",
    "REMINDER_FROM_EMAIL",
)
WRITER_VARS = (
    "GROW_TRACK_WRITERS_ENABLED",
    "GROW_TRACK_DISCOVERY_ENABLED",
    "GROW_TRACK_VERIFICATION_ENABLED",
    "GROW_TRACK_INGESTION_ENABLED",
    "GROW_TRACK_HIRING_ENABLED",
)
RLS_TABLES = {
    "profiles",
    "jobs",
    "applications",
    "job_alerts",
    "email_events",
    "ats_analyses",
    "application_status_events",
    "organizations",
    "sources",
    "source_runs",
    "opportunity_imports",
    "opportunity_dismissals",
    "opportunity_health_runs",
    "opportunity_health_checks",
    "opportunity_notices",
    "organization_follows",
    "mail_integrations",
    "mail_ingest_receipts",
    "reminder_deliveries",
    "reminder_delivery_events",
}


def _present(environ: dict[str, str], name: str) -> bool:
    return bool(environ.get(name, "").strip())


def _enabled(environ: dict[str, str], name: str) -> bool:
    return environ.get(name, "").strip().lower() == "true"


def _rls_tables(root: Path) -> set[str]:
    found = set()
    folder = root / "supabase" / "migrations"
    for path in folder.glob("*.sql"):
        for line in path.read_text(encoding="utf-8").splitlines():
            text = line.lower()
            if "enable row level security" not in text:
                continue
            parts = text.split()
            if "table" in parts:
                name = parts[parts.index("table") + 1].split(".")[-1]
                found.add(name)
    return found


def assess(environ: dict[str, str] | None = None, root: Path | None = None, connect=None) -> dict:
    env = environ if environ is not None else dict(os.environ)
    base = root or ROOT
    migrations = sorted(path.name for path in (base / "supabase" / "migrations").glob("*.sql"))
    rls = _rls_tables(base)
    callback = (base / "src" / "app" / "auth" / "callback" / "route.ts").is_file()
    sign_in = (base / "src" / "components" / "sign-in-panel.tsx").read_text(encoding="utf-8")
    worker = (base / "src" / "lib" / "reminder-worker.ts").read_text(encoding="utf-8")
    route = (base / "src" / "app" / "api" / "agents" / "reminder-worker" / "route.ts").read_text(encoding="utf-8")
    adapter = (base / "src" / "lib" / "reminder-supabase-queue.ts").read_text(encoding="utf-8")
    workflows = list((base / ".github" / "workflows").glob("*.yml"))
    workflow_text = {path.name: path.read_text(encoding="utf-8") for path in workflows}
    reminder_workflow = workflow_text.get("reminder_worker.yml", "")
    writer_hints = ("fetch_jobs.py", "verify_opportunities.py", "discover_organizations.py", "refresh_hiring.py")
    writer_workflows = [name for name, text in workflow_text.items() if "writer_gate.py" in text]
    legacy_ungated = [
        name for name, text in workflow_text.items()
        if any(hint in text for hint in writer_hints) and "writer_gate.py" not in text
    ]
    connectivity = "not_run"
    if connect is not None:
        connectivity = connect()
    elif _present(env, "NEXT_PUBLIC_SUPABASE_URL") and _present(env, "SUPABASE_SERVICE_ROLE_KEY"):
        connectivity = "credentials_present_not_probed"
    switches = {name: _enabled(env, name) for name in WRITER_VARS}
    production_blockers = []
    if not all(switches.values()):
        production_blockers.append("writer_switches_off")
    if not _enabled(env, "RESEND_CONFIGURED"):
        production_blockers.append("resend_not_marked_configured")
    if env.get("GROW_TRACK_PRODUCTION_DEPLOYED", "").strip().lower() == "true":
        production_blockers.append("production_flag_unexpected")
    return {
        "environment": {name: _present(env, name) for name in REQUIRED_ENV},
        "reminder_environment": {name: _present(env, name) for name in REMINDER_ENV},
        "reminder_queue_adapter": (
            "openSupabaseReminderQueue" in route
            and "createSqlReminderQueue" in adapter
            and "fixture" not in route
        ),
        "reminder_scheduler": (
            "reminder_schedule.py" in reminder_workflow
            and "writer_gate.py" not in reminder_workflow
            and "grow-track-reminder" in reminder_workflow
        ),
        "migrations": len(migrations),
        "migration_files_present": len(migrations) >= 8,
        "rls_missing_tables": sorted(RLS_TABLES - rls),
        "auth_callback": callback and "/auth/callback" in sign_in,
        "reminder_worker": "processReminderQueue" in worker and "claimDue" in worker,
        "writer_workflows": sorted(writer_workflows),
        "legacy_ungated_workflows": sorted(legacy_ungated),
        "switches": switches,
        "connectivity": connectivity,
        "static_checks": {
            "auth_callback_files": callback and "/auth/callback" in sign_in,
            "rls_migration_gap": sorted(RLS_TABLES - rls),
            "writer_workflows_gated": sorted(writer_workflows),
            "legacy_ungated_workflows": sorted(legacy_ungated),
            "switches_from_process_env": switches,
        },
        "hosted_unverified": [
            "live_rls_enforcement",
            "live_auth_callback",
            "proof_user_rows",
            "vercel_production_env_values",
            "production_deployment_of_this_branch",
            "hosted_reminder_migration",
            "live_reminder_queue",
        ],
        "production_go": False,
        "production_blockers": production_blockers or ["not_approved"],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Report release readiness without printing secrets.")
    parser.add_argument("--connect", action="store_true", help="Read one hosted job count. No writes.")
    args = parser.parse_args(argv)
    from fetch_jobs import load_dotenv

    load_dotenv(ROOT / ".env.local")
    connect = None
    if args.connect:
        def connect() -> str:
            from orchestrate import live_metrics

            try:
                counts = live_metrics()
            except Exception as error:
                return "failed:" + error.__class__.__name__
            stored = counts.get("stored")
            return f"ok:{stored}" if isinstance(stored, int) else "failed:shape"

    report = assess(connect=connect)
    print(json.dumps(report, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
