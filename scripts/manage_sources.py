#!/usr/bin/env python3
"""Enable or record permitted career-board sources.

Requires SUPABASE_SERVICE_ROLE_KEY. Refuses to enable a source unless
terms_review_status is already permitted. Does not scrape LinkedIn or
turn a program page into a listing.
"""

from __future__ import annotations

import argparse
import os
import sys
import urllib.parse
from pathlib import Path

from ingest.registry import can_enable, rest_json, slug_ok

PUBLIC_HOSTS = {
    "greenhouse": {"boards-api.greenhouse.io", "boards.greenhouse.io", "job-boards.greenhouse.io"},
    "lever": {"api.lever.co", "jobs.lever.co"},
    "ashby": {"api.ashbyhq.com", "jobs.ashbyhq.com"},
    "smartrecruiters": {"api.smartrecruiters.com", "jobs.smartrecruiters.com", "careers.smartrecruiters.com"},
}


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


def source_url_ok(provider: str, value: str) -> bool:
    parsed = urllib.parse.urlparse(value)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and not parsed.username and host in PUBLIC_HOSTS.get(provider, set())


def find_source(url: str, key: str, provider: str, external_key: str) -> dict | None:
    path = (
        "/rest/v1/sources?select=id,provider,external_key,enabled,terms_review_status,health"
        f"&provider=eq.{urllib.parse.quote(provider)}&external_key=eq.{urllib.parse.quote(external_key)}&limit=1"
    )
    _status, payload = rest_json(url, key, "GET", path)
    if isinstance(payload, list) and payload:
        return payload[0]
    return None


def cmd_list(url: str, key: str) -> int:
    _status, payload = rest_json(
        url,
        key,
        "GET",
        "/rest/v1/sources?select=provider,external_key,enabled,terms_review_status,health,consecutive_failures&order=provider.asc",
    )
    if not isinstance(payload, list):
        print("No sources returned.", file=sys.stderr)
        return 1
    for row in payload:
        print(
            f"{row.get('provider')}:{row.get('external_key')} "
            f"enabled={row.get('enabled')} terms={row.get('terms_review_status')} "
            f"health={row.get('health')} failures={row.get('consecutive_failures')}"
        )
    return 0


def cmd_enable(url: str, key: str, provider: str, external_key: str) -> int:
    row = find_source(url, key, provider, external_key)
    if not row:
        print("Source was not found.", file=sys.stderr)
        return 1
    if not can_enable(str(row.get("terms_review_status") or "")):
        print("Refusing to enable a source until terms_review_status is permitted.", file=sys.stderr)
        return 2
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{row['id']}", {"enabled": True})
    print(f"Enabled {provider}:{external_key}.")
    return 0


def cmd_disable(url: str, key: str, provider: str, external_key: str) -> int:
    row = find_source(url, key, provider, external_key)
    if not row:
        print("Source was not found.", file=sys.stderr)
        return 1
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{row['id']}", {"enabled": False})
    print(f"Disabled {provider}:{external_key}.")
    return 0


def cmd_permit(url: str, key: str, provider: str, external_key: str) -> int:
    row = find_source(url, key, provider, external_key)
    if not row:
        print("Source was not found.", file=sys.stderr)
        return 1
    rest_json(url, key, "PATCH", f"/rest/v1/sources?id=eq.{row['id']}", {"terms_review_status": "permitted"})
    print(f"Marked {provider}:{external_key} permitted. Enable is a separate step.")
    return 0


def cmd_add(url: str, key: str, provider: str, external_key: str, name: str, source_url: str) -> int:
    if provider not in PUBLIC_HOSTS or not slug_ok(external_key) or not source_url_ok(provider, source_url):
        print("Only https Greenhouse, Lever, Ashby, and SmartRecruiters board URLs can be added.", file=sys.stderr)
        return 2
    rest_json(
        url,
        key,
        "POST",
        "/rest/v1/sources",
        {
            "name": name[:140],
            "source_url": source_url,
            "source_type": "job_board_api",
            "provider": provider,
            "external_key": external_key,
            "enabled": False,
            "terms_review_status": "pending",
            "categories": ["job"],
            "polling_interval_hours": 4,
            "access_notes": "Added disabled. Listing reads use the public board API. Applications are not submitted.",
            "rate_limit_per_minute": 30,
        },
    )
    print(f"Added {provider}:{external_key} as pending and disabled.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Administer permitted opportunity sources.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list")
    for name in ("enable", "disable", "permit"):
        command = sub.add_parser(name)
        command.add_argument("--provider", required=True)
        command.add_argument("--key", required=True)
    add = sub.add_parser("add")
    add.add_argument("--provider", required=True)
    add.add_argument("--key", required=True)
    add.add_argument("--name", required=True)
    add.add_argument("--url", required=True)
    args = parser.parse_args(argv)
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env.local")
    try:
        url, key = credentials()
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    if args.command == "list":
        return cmd_list(url, key)
    if args.command == "enable":
        return cmd_enable(url, key, args.provider, args.key)
    if args.command == "disable":
        return cmd_disable(url, key, args.provider, args.key)
    if args.command == "permit":
        return cmd_permit(url, key, args.provider, args.key)
    return cmd_add(url, key, args.provider, args.key, args.name, args.url)


if __name__ == "__main__":
    raise SystemExit(main())
