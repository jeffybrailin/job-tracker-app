"""Fail closed before a workflow writer runs.

Live execution needs the default branch, a schedule or manual dispatch, the
global switch, and the stage switch when that stage has one. Missing values
block the write. This file does not set the variables.
"""

from __future__ import annotations

import argparse
import os
import sys

GLOBAL_SWITCH = "GROW_TRACK_WRITERS_ENABLED"
STAGE_SWITCH = {
    "discovery": "GROW_TRACK_DISCOVERY_ENABLED",
    "verification": "GROW_TRACK_VERIFICATION_ENABLED",
    "ingestion": "GROW_TRACK_INGESTION_ENABLED",
    "hiring": "GROW_TRACK_HIRING_ENABLED",
}


def _enabled(environ: dict[str, str], name: str) -> bool:
    return environ.get(name, "").strip().lower() == "true"


def blocked_reasons(stage: str, environ: dict[str, str] | None = None) -> list[str]:
    env = environ if environ is not None else dict(os.environ)
    reasons: list[str] = []
    if stage not in STAGE_SWITCH:
        reasons.append("stage")
    if env.get("GITHUB_REF", "") != "refs/heads/main":
        reasons.append("ref")
    if env.get("GITHUB_EVENT_NAME", "") not in {"schedule", "workflow_dispatch"}:
        reasons.append("event")
    if not _enabled(env, GLOBAL_SWITCH):
        reasons.append(GLOBAL_SWITCH)
    extra = STAGE_SWITCH.get(stage, "")
    if extra and not _enabled(env, extra):
        reasons.append(extra)
    return reasons


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Block a live writer unless the repository switches allow it.")
    parser.add_argument("--stage", required=True, choices=sorted(STAGE_SWITCH))
    args = parser.parse_args(argv)
    reasons = blocked_reasons(args.stage)
    if reasons:
        print("blocked " + ",".join(reasons))
        return 3
    print(f"allowed {args.stage}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
