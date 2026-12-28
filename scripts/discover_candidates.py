"""Plan source discovery from the persistent candidate registry.

Does not fetch a candidate whose last result is still inside its retry window.
Does not guess an ATS token. --probe is refused until a due row has an official URL.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from ingest.candidates import discovery_plan, is_due, load_registry, valid_official_url


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="List source candidates that are due for a check.")
    parser.add_argument("--dry-run", action="store_true", help="Print the plan without probing.")
    parser.add_argument("--probe", action="store_true", help="Reserved. Refused while no due official URL is eligible.")
    parser.add_argument("--registry", default="", help="Registry JSON path. Defaults to scripts/data/source_candidates.json.")
    args = parser.parse_args(argv)
    mode = os.environ.get("GROW_TRACK_PIPELINE_MODE", "").strip().lower()
    if args.probe and mode in {"plan", "dry-run"}:
        print("probe refused: pipeline mode does not permit probing")
        return 2
    path = Path(args.registry) if args.registry else None
    payload = load_registry(path)
    now = datetime.now(timezone.utc)
    plan = discovery_plan(payload, now)
    due_urls = [row for row in plan["due"] if valid_official_url(row.get("official_url")) and is_due(row, now)]
    summary = {
        "sources_considered": len(payload.get("candidates") or []),
        "due": plan["due_count"],
        "held": plan["held_count"],
        "probed": 0,
        "failures": 0,
    }
    print("summary " + json.dumps(summary, sort_keys=True))
    if args.probe and not args.dry_run:
        if due_urls:
            print("probe refused: a due URL still needs a permitted adapter run, and this command does not guess tokens")
            return 2
        print("probe skipped: no due official URL")
    elif plan["due_count"]:
        print("due " + ",".join(str(row.get("id")) for row in plan["due"]))
    else:
        print("no candidate is due")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
