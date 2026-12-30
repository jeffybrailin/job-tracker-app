"""Disabled-by-default reminder tick. It never sends mail and never reads profiles."""

from __future__ import annotations

import os


def decision(env: dict[str, str]) -> tuple[bool, str]:
    if env.get("GROW_TRACK_REMINDER_WORKER_ENABLED") != "true":
        return False, "disabled"
    if env.get("GITHUB_REF") != "refs/heads/main":
        return False, "ref"
    if env.get("GITHUB_EVENT_NAME") not in {"schedule", "workflow_dispatch"}:
        return False, "event"
    return True, "armed"


def main(argv: list[str] | None = None, env: dict[str, str] | None = None) -> int:
    del argv
    allowed, reason = decision(dict(os.environ if env is None else env))
    if not allowed:
        print(f"reminder worker {reason}; no delivery")
        return 0
    print("reminder worker armed; hosted profiles are not processed in this milestone")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
