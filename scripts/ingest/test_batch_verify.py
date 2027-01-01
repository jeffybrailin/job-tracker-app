"""Regression tests for board-level opportunity verification."""

from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from ingest.batch_verify import (
    HEALTH_PATCH_KEYS,
    BoardIndex,
    Listing,
    decide_job,
    duplicate_external_ids,
    fetch_with_retry,
    group_boards,
    health_patch,
    load_ashby,
    load_checkpoint,
    load_greenhouse,
    load_lever,
    load_smartrecruiters,
    page_after,
    resume_pending,
    resume_scan_cursor,
    save_checkpoint,
    select_unchecked_first,
)


def _job(posting: str, url: str | None = None) -> dict:
    apply_url = url or f"https://boards.greenhouse.io/acme/jobs/{posting}"
    return {
        "id": f"job-{posting}",
        "external_id": f"greenhouse:acme:{posting}",
        "apply_url": apply_url,
        "official_source_url": apply_url,
        "application_status": "saved",
    }


class BatchVerifyTests(unittest.TestCase):
    def test_never_checked_rows_come_first(self):
        rows = [
            {"id": "b", "health_checked_at": "2026-01-01T00:00:00Z", "saved": True},
            {"id": "c", "health_checked_at": None},
            {"id": "a", "health_checked_at": None},
        ]
        picked = select_unchecked_first(rows, 3)
        self.assertEqual([row["id"] for row in picked], ["a", "c", "b"])

    def test_provider_batch_uses_one_listing_fetch(self):
        calls = []

        def fetch(url):
            calls.append(url)
            body = {
                "jobs": [
                    {"id": 1, "absolute_url": "https://boards.greenhouse.io/acme/jobs/1"},
                    {"id": 2, "absolute_url": "https://boards.greenhouse.io/acme/jobs/2"},
                ]
            }
            return 200, json.dumps(body), False

        rows = [_job("1"), _job("2")]
        groups, unmapped = group_boards(rows)
        self.assertEqual(list(groups), [("greenhouse", "acme")])
        self.assertEqual(unmapped, [])
        index = load_greenhouse(fetch, "acme")
        self.assertEqual(len(calls), 1)
        self.assertTrue(index.complete)
        self.assertEqual({row["id"]: decide_job(row, index, 0)["result"]["availability"] for row in rows}, {"job-1": "open", "job-2": "open"})

    def test_custom_domain_matches_greenhouse_id(self):
        index = BoardIndex("greenhouse", "instacart", True, {"99": Listing("99", "https://job-boards.greenhouse.io/instacart/jobs/99")})
        job = _job("99", "https://instacart.careers/job?gh_jid=99")
        job["external_id"] = "greenhouse:instacart:99"
        self.assertEqual(decide_job(job, index, 0)["result"]["availability"], "open")

    def test_complete_lever_pagination(self):
        def fetch(url):
            if "skip=0" in url:
                payload = [{"id": f"id{i}", "hostedUrl": f"https://jobs.lever.co/acme/id{i}"} for i in range(100)]
                return 200, json.dumps(payload), False
            if "skip=100" in url:
                return 200, json.dumps([{"id": "id100", "hostedUrl": "https://jobs.lever.co/acme/id100"}]), False
            raise AssertionError(url)

        index = load_lever(fetch, "acme")
        self.assertTrue(index.complete)
        self.assertEqual(len(index.listings), 101)
        present = {
            "external_id": "lever:acme:id100",
            "apply_url": "https://jobs.lever.co/acme/id100",
            "official_source_url": "https://jobs.lever.co/acme/id100",
        }
        self.assertEqual(decide_job(present, index, 0)["result"]["availability"], "open")

    def test_incomplete_pagination_does_not_close_missing_ids(self):
        def fetch(url):
            posting = "aaaa" if "skip=0" in url else "bbbb"
            return 200, json.dumps([{"id": posting, "hostedUrl": f"https://jobs.lever.co/acme/{posting}"}]), False

        index = load_lever(fetch, "acme", page_size=1, max_pages=2)
        self.assertFalse(index.complete)
        missing = {
            "external_id": "lever:acme:zzzz",
            "apply_url": "https://jobs.lever.co/acme/zzzz",
            "official_source_url": "https://jobs.lever.co/acme/zzzz",
        }
        self.assertIsNone(decide_job(missing, index, 0))
        listed = {
            "external_id": "lever:acme:aaaa",
            "apply_url": "https://jobs.lever.co/acme/aaaa",
            "official_source_url": "https://jobs.lever.co/acme/aaaa",
        }
        self.assertEqual(decide_job(listed, index, 0)["result"]["availability"], "open")

    def test_smartrecruiters_pagination_stops_at_total(self):
        def fetch(url):
            self.assertIn("destination=PUBLIC", url)
            if "offset=0" not in url:
                raise AssertionError(url)
            return 200, json.dumps({"totalFound": 1, "content": [{"id": "abc123", "ref": "https://jobs.smartrecruiters.com/acme/abc123"}]}), False

        index = load_smartrecruiters(fetch, "acme")
        self.assertTrue(index.complete)
        self.assertEqual(set(index.listings), {"abc123"})

    def test_repeated_verification_is_stable(self):
        index = BoardIndex("greenhouse", "acme", True, {"5": Listing("5", "https://boards.greenhouse.io/acme/jobs/5")})
        job = _job("5")
        self.assertEqual(decide_job(job, index, 0)["result"], decide_job(job, index, 0)["result"])

    def test_temporary_provider_failure_leaves_rows_unchecked(self):
        calls = {"n": 0}

        def fetch(_url):
            calls["n"] += 1
            if calls["n"] < 3:
                return 503, "", False
            return 200, json.dumps({"jobs": [{"id": 9, "absolute_url": "https://boards.greenhouse.io/acme/jobs/9"}]}), False

        status, _body, truncated = fetch_with_retry(fetch, "https://boards-api.greenhouse.io/v1/boards/acme/jobs", sleep=lambda _delay: None)
        self.assertEqual(status, 200)
        self.assertFalse(truncated)
        self.assertGreaterEqual(calls["n"], 3)
        failed = BoardIndex("greenhouse", "acme", False, {}, "http_503")
        self.assertIsNone(decide_job(_job("9"), failed, 0))

    def test_missing_external_id_is_not_closed(self):
        decision = decide_job({"id": "x", "external_id": "", "apply_url": "https://example.com/jobs/1"}, None, 0)
        self.assertEqual(decision["result"]["failure"], "missing_external_id")
        self.assertEqual(decision["result"]["availability"], "requires_manual")
        self.assertFalse(decision["result"]["hideFromActiveFeed"])
        self.assertIsNone(decide_job({"id": "programme", "external_id": "official:nus-soc-sri:2027"}, None, 0))

    def test_absent_id_on_a_complete_board_is_review_not_closed(self):
        index = BoardIndex("greenhouse", "acme", True, {})
        decision = decide_job(_job("5"), index, 0)
        self.assertEqual(decision["result"]["availability"], "requires_manual")
        self.assertEqual(decision["result"]["failure"], "provider_missing")
        self.assertFalse(decision["result"]["hideFromActiveFeed"])

    def test_smartrecruiters_slug_matches_the_requisition(self):
        posting = "743999912345678"
        url = f"https://jobs.smartrecruiters.com/Continental/{posting}-engineer"
        index = BoardIndex(
            "smartrecruiters",
            "Continental",
            True,
            {posting: Listing(posting, f"https://jobs.smartrecruiters.com/Continental/{posting}")},
        )
        decision = decide_job(
            {
                "id": "sr",
                "external_id": f"smartrecruiters:Continental:{posting}",
                "apply_url": url,
                "official_source_url": url,
            },
            index,
            0,
        )
        self.assertEqual(decision["result"]["availability"], "open")
        short = BoardIndex("greenhouse", "acme", True, {"9": Listing("9", "https://boards.greenhouse.io/acme/jobs/9")})
        missed = decide_job(_job("9", "https://boards.greenhouse.io/acme/jobs/99-other"), short, 0)
        self.assertEqual(missed["result"]["failure"], "conflicting_evidence")

    def test_conflicting_url_is_not_open(self):
        index = BoardIndex("greenhouse", "acme", True, {"5": Listing("5", "https://boards.greenhouse.io/acme/jobs/5")})
        job = _job("5", "https://example.com/unrelated")
        decision = decide_job(job, index, 0)
        self.assertEqual(decision["result"]["failure"], "conflicting_evidence")
        self.assertNotEqual(decision["result"]["availability"], "open")

    def test_http_200_without_a_listing_is_not_open(self):
        index = load_greenhouse(lambda _url: (200, "not-json", False), "acme")
        self.assertFalse(index.complete)
        self.assertIsNone(decide_job(_job("1"), index, 0))
        truncated = load_ashby(lambda _url: (200, '{"jobs":[]}', True), "acme")
        self.assertFalse(truncated.complete)
        self.assertIsNone(decide_job({"external_id": "ashby:acme:job", "apply_url": "https://jobs.ashbyhq.com/acme/job"}, truncated, 0))

    def test_interrupted_run_recovery(self):
        rows = [
            {"id": "a", "health_checked_at": None},
            {"id": "b", "health_checked_at": None},
            {"id": "c", "health_checked_at": "2026-01-01T00:00:00Z"},
        ]
        self.assertEqual([row["id"] for row in resume_pending(rows, {"a"}, 10)], ["b"])
        cooling = {"cursor": "a", "deferred": {"greenhouse:acme": "2099-01-01T00:00:00+00:00"}}
        now = datetime(2026, 12, 22, tzinfo=timezone.utc)
        self.assertEqual(resume_scan_cursor(cooling, now), "a")
        ready = {"cursor": "a", "deferred": {"greenhouse:acme": "2020-01-01T00:00:00+00:00"}}
        self.assertIsNone(resume_scan_cursor(ready, now))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "checkpoint.json"
            save_checkpoint(path, {"cursor": "b", "deferred": {}})
            self.assertEqual(load_checkpoint(path)["cursor"], "b")

    def test_newer_than_zero_does_not_add_a_discovered_filter(self):
        from verify_opportunities import discovered_since

        self.assertEqual(discovered_since(0), "")
        self.assertIn("discovered_at=gte.", discovered_since(2))

    def test_cursor_pages_do_not_overlap(self):
        rows = [{"id": str(item), "health_checked_at": None} for item in range(5)]
        first = page_after(rows, None, 2)
        second = page_after(rows, first[-1]["id"], 2)
        self.assertEqual([row["id"] for row in first], ["0", "1"])
        self.assertEqual([row["id"] for row in second], ["2", "3"])

    def test_duplicates_do_not_change_application_status(self):
        rows = [
            {**_job("5"), "id": "1", "application_status": "saved"},
            {**_job("5"), "id": "2", "application_status": "applied"},
        ]
        self.assertEqual(duplicate_external_ids(rows), {"greenhouse:acme:5"})
        index = BoardIndex("greenhouse", "acme", True, {"5": Listing("5", "https://boards.greenhouse.io/acme/jobs/5")})
        checked = decide_job(rows[0], index, 0)
        _result, patch = health_patch(rows[0], checked, "2026-12-22T00:00:00+00:00")
        self.assertTrue(set(patch).issubset(HEALTH_PATCH_KEYS))
        self.assertNotIn("status", patch)
        self.assertNotIn("application_status", patch)
        self.assertEqual(rows[0]["application_status"], "saved")
        self.assertEqual(rows[1]["application_status"], "applied")

    def test_not_modified_board_does_not_close_or_skip_the_previous_state(self):
        index = load_greenhouse(lambda url: (304, "", False), "acme")
        self.assertEqual(index.error, "not_modified")
        self.assertIsNone(decide_job(_job("1"), index, 0))
        from ingest.batch_verify import checked_from_index

        checked = checked_from_index({**_job("1"), "availability_state": "open"}, index, 0)
        self.assertEqual(checked["result"]["availability"], "open")
        self.assertNotEqual(checked["result"]["availability"], "closed")

    def test_quotas_reserve_every_tier_and_sum_to_the_limit(self):
        from ingest.batch_verify import VERIFICATION_TIERS, daily_verification_need, spread_sample, verification_quotas

        quotas = verification_quotas(2000)
        self.assertEqual(sum(quotas.values()), 2000)
        self.assertEqual(set(quotas), set(VERIFICATION_TIERS))
        self.assertTrue(all(value >= 200 for value in quotas.values()))
        self.assertGreater(quotas["approaching"], quotas["unchecked"])
        small = verification_quotas(6)
        self.assertTrue(all(value >= 1 for value in small.values()))
        need = daily_verification_need(14000, 7, 2, 2000)
        self.assertEqual(need["required_per_day"], 2000)
        self.assertTrue(need["fits"])
        rows = [
            {"id": "a", "source_ats": "greenhouse", "country": "India"},
            {"id": "b", "source_ats": "greenhouse", "country": "India"},
            {"id": "c", "source_ats": "lever", "country": "United States"},
        ]
        picked = spread_sample(rows, 2)
        self.assertEqual(len(picked), 2)
        self.assertEqual(len({row["source_ats"] for row in picked}), 2)

    def test_balanced_filters_keep_stale_rows_out_of_the_closed_state(self):
        from datetime import datetime, timezone

        from verify_opportunities import balanced_filter, bookmark_filter, sample_bucket

        now = datetime(2026, 12, 31, tzinfo=timezone.utc)
        stale = balanced_filter("stale", now)
        self.assertIn("health_checked_at=lt.", stale)
        self.assertIn("listing_status=not.in.(closed,expired,removed)", stale)
        self.assertNotIn("availability_state=eq.closed", stale)
        approaching = balanced_filter("approaching", now)
        self.assertIn("health_checked_at=gte.", approaching)
        self.assertIn("health_checked_at=lt.", approaching)
        self.assertIn("country=eq.India", balanced_filter("india", now))
        self.assertIn("remote_eligibility=eq.india", balanced_filter("india_remote", now))
        self.assertIn("research_internship", balanced_filter("research", now))
        self.assertIn("health_checked_at=is.null", balanced_filter("unchecked", now))
        self.assertIn("id=in.(job-1)", bookmark_filter(["job-1"], "2026-12-26T00:00:00+00:00"))
        self.assertEqual(sample_bucket(None, True), "provider_failure")
        self.assertEqual(sample_bucket("open", False), "still_open")
        self.assertEqual(sample_bucket("closed", False), "closed")
        self.assertEqual(sample_bucket("expired", False), "expired")
        self.assertEqual(sample_bucket("requires_manual", False), "requires_manual")


if __name__ == "__main__":
    unittest.main()
