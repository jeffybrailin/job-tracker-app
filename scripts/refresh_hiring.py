#!/usr/bin/env python3
"""Store verified-open counts on organizations.

Hiring now is the number of stored roles whose health check is open or
closing soon. Industry, funding, and headcount are not filled in here.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

from ingest.discover import hiring_label
from ingest.registry import rest_json


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def credentials() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.")
    return url, key


def page(url: str, key: str, path: str) -> list[dict]:
    rows: list[dict] = []
    cursor = None
    while True:
        query = path + ("&" if "?" in path else "?") + "order=id.asc&limit=1000"
        if cursor:
            query += f"&id=gt.{cursor}"
        _status, payload = rest_json(url, key, "GET", query)
        if not isinstance(payload, list) or not payload:
            break
        rows.extend(payload)
        cursor = payload[-1].get("id")
        if len(payload) < 1000 or not cursor:
            break
    return rows


def opening_counts(rows: list[dict]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for row in rows:
        organization_id = row.get("organization_id")
        if organization_id:
            counts[organization_id] = counts.get(organization_id, 0) + 1
    return counts


def main() -> int:
    mode = os.environ.get("GROW_TRACK_PIPELINE_MODE", "").strip().lower()
    if mode in {"plan", "dry-run"}:
        print(json.dumps({"status": "planned" if mode == "plan" else "dry-run", "writes": 0, "executed": False}))
        return 0
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    url, key = credentials()
    openings = page(
        url,
        key,
        "/rest/v1/jobs?select=id,organization_id&verification_status=eq.verified_source"
        "&availability_state=in.(open,closing_soon)&organization_id=not.is.null",
    )
    counts = opening_counts(openings)
    organizations = page(url, key, "/rest/v1/organizations?select=id,verified_active_openings")
    now = datetime.now(timezone.utc).isoformat()
    changed = 0
    hiring = 0
    for org in organizations:
        organization_id = org.get("id")
        if not organization_id:
            continue
        count = counts.get(organization_id, 0)
        previous = org.get("verified_active_openings")
        if previous == count or (previous is None and count == 0):
            if count > 0:
                hiring += 1
            continue
        patch = {"verified_active_openings": count, "updated_at": now}
        if count > 0:
            patch["last_hiring_verified_at"] = now
            hiring += 1
        rest_json(url, key, "PATCH", f"/rest/v1/organizations?id=eq.{organization_id}", patch, prefer="return=minimal")
        changed += 1
    print(
        f"hiring refresh openings={sum(counts.values())} organizations_hiring={hiring} "
        f"updated={changed} label={hiring_label(sum(counts.values()), 'ok')}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
