"""Disabled-by-default reminder tick. It posts to the app only when armed, and it never sends mail itself."""

from __future__ import annotations

import os
import urllib.request


def decision(env: dict[str, str]) -> tuple[bool, str]:
    if env.get("GROW_TRACK_REMINDER_WORKER_ENABLED") != "true":
        return False, "disabled"
    if env.get("GITHUB_REF") != "refs/heads/main":
        return False, "ref"
    if env.get("GITHUB_EVENT_NAME") not in {"schedule", "workflow_dispatch"}:
        return False, "event"
    return True, "armed"


def main(argv: list[str] | None = None, env: dict[str, str] | None = None, opener=None) -> int:
    del argv
    current = dict(os.environ if env is None else env)
    allowed, reason = decision(current)
    if not allowed:
        print(f"reminder worker {reason}; no delivery")
        return 0
    url = current.get("GROW_TRACK_APP_URL", "").strip().rstrip("/")
    secret = current.get("GROW_TRACK_REMINDER_WORKER_SECRET", "").strip()
    if not url.startswith("https://") or len(secret) < 16:
        print("reminder worker armed; endpoint or secret missing; no delivery")
        return 0
    target = url + "/api/agents/reminder-worker"
    request = urllib.request.Request(
        target,
        data=b"{}",
        method="POST",
        headers={
            "Authorization": f"Bearer {secret}",
            "Content-Type": "application/json",
            "User-Agent": "grow-track-reminder-schedule",
        },
    )
    send = opener or urllib.request.urlopen
    try:
        with send(request, timeout=20) as response:
            status = getattr(response, "status", None) or getattr(response, "code", 0)
            print(f"reminder worker posted status={status}")
    except Exception as error:
        print(f"reminder worker post failed ({error.__class__.__name__})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
