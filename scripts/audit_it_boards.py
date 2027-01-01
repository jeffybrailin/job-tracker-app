#!/usr/bin/env python3
"""Read-only live audit of candidate employer boards. No credentials or DB writes.

Counts are provider-listed snapshot rows, NOT verified-open Grow Track rows.
Does not download full descriptions or visit application forms.
"""
from __future__ import annotations
import argparse
import json
import time
from urllib.parse import quote
from discover_organizations import fetch_status
from ingest.discover import names_match
from ingest.it_boards import IT_BOARD_CANDIDATES
from ingest.normalize import classify_location

def audit_board(provider: str, token: str, expected: str) -> dict:
    if provider == "greenhouse":
        base = f"https://boards-api.greenhouse.io/v1/boards/{quote(token)}"
        status, body = fetch_status(base)
        if status != 200:
            return {"status": status, "identity": False}
        try:
            name = json.loads(body).get("name")
        except (json.JSONDecodeError, AttributeError, UnicodeDecodeError):
            return {"status": "invalid_metadata", "identity": False}
        if not isinstance(name, str) or not names_match(expected, name):
            return {"status": "identity_mismatch", "identity": False}
        time.sleep(1.1)
        status, body = fetch_status(base + "/jobs?content=false")
        if status != 200:
            return {"status": status, "identity": True}
        try:
            jobs = json.loads(body).get("jobs")
        except (json.JSONDecodeError, AttributeError, UnicodeDecodeError):
            return {"status": "invalid_list", "identity": True}
        if not isinstance(jobs, list):
            return {"status": "invalid_list", "identity": True}
        unique = {str(j["id"]): j for j in jobs if isinstance(j, dict) and j.get("id") is not None}
        india = sum(classify_location((j.get("location") or {}).get("name", ""))["country"] == "India"
                    for j in unique.values() if isinstance(j.get("location"), dict))
        return {"status": 200, "identity": True, "name": name, "provider_listed": len(unique), "sample_india": india, "sample_count": len(unique)}
    base = f"https://api.smartrecruiters.com/v1/companies/{quote(token)}/postings?limit=100&offset=0&destination=PUBLIC"
    status, body = fetch_status(base)
    if status != 200:
        return {"status": status, "identity": False}
    try:
        data = json.loads(body)
        jobs = data.get("content")
        total = data.get("totalFound")
        name = jobs[0].get("company", {}).get("name") if isinstance(jobs, list) and jobs else None
    except (json.JSONDecodeError, UnicodeDecodeError, AttributeError, IndexError, TypeError):
        return {"status": "invalid_list", "identity": False}
    if not isinstance(name, str) or not names_match(expected, name) or not isinstance(total, int):
        return {"status": "identity_unknown_or_mismatch", "identity": False}
    unique = {str(j["id"]): j for j in jobs if isinstance(j, dict) and j.get("id") is not None}
    india = sum(str(j.get("location", {}).get("country", "")).lower() in {"in", "india"} for j in unique.values() if isinstance(j.get("location"), dict))
    return {"status": 200, "identity": True, "name": name, "provider_listed": total, "sample_india": india, "sample_count": len(unique)}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=["greenhouse", "smartrecruiters"])
    parser.add_argument("--limit", type=int, default=12, help="maximum candidate boards (1–34)")
    args = parser.parse_args()
    candidates = [(p, k, n) for (p, k), n in IT_BOARD_CANDIDATES.items() if not args.provider or p == args.provider]
    selected = candidates[: max(1, min(len(candidates), args.limit))]
    results = []
    for provider, token, expected in selected:
        data = {"provider": provider, "token": token, **audit_board(provider, token, expected)}
        results.append(data)
        print(json.dumps(data), flush=True)
        time.sleep(2.1)
    passed = [result for result in results if result.get("status") == 200 and result.get("identity")]
    print(json.dumps({"attempted": len(results), "identity_confirmed": len(passed), "provider_listed": sum(row.get("provider_listed", 0) for row in passed), "sampled": sum(row.get("sample_count", 0) for row in passed), "sample_india": sum(row.get("sample_india", 0) for row in passed), "database_writes": 0}), flush=True)

if __name__ == "__main__":
    main()
