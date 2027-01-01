# IT opportunity discovery

Explore now opens on IT jobs (India by default), with nine title-based role
families, entry-level/graduate and internship tracks, employer board source
filters, and a **confirmed open** filter that requires a verified source,
a positive availability state and a health check no more than seven days old.
Other opportunity categories and saved applications remain available. The
IT filter is conservative, not an employer's complete occupational taxonomy;
use All opportunities if a title is ambiguous.

The source panel reads enabled/permitted source count, healthy source count,
and most recent successful sync from the current registry. No LinkedIn or
Naukri read integration is represented as connected. LinkedIn's Job Posting
API is an approved partner product for posting vacancies, not a public API for
reading every vacancy from its site. Naukri access requires an authorized feed
and terms review. Users can import a permitted URL or pasted text to their
private review queue without fetching restricted content.

## Public source expansion

34 named candidate IT employers are in `scripts/ingest/it_boards.py`. Candidate
slugs are hypotheses, not registered sources or job counts. New candidate
registration requires a public response whose organization name matches the
expected employer; Greenhouse candidates also require a valid public posting
list. Empty/unavailable/mismatched responses do not establish hiring. Newly registered candidates use an IT-focus source category; irrelevant titles are skipped before retrieving details, while complete board membership is retained for safe removal checks. Existing sources remain unchanged. Paged API calls honor the registered rate limit. The source registry uses stable pagination beyond the default response cap and does not re-enable fallback sources when it is unavailable or intentionally empty.

The existing public adapters use documented jobs feeds:
- https://developers.greenhouse.io/job-board.html
- https://github.com/lever/postings-api
- https://developers.ashbyhq.com/docs/public-job-posting-api
- https://developers.smartrecruiters.com/docs/posting-api

Read-only source audit (no Supabase credentials / no writes) from repo root:

```bash
python scripts/audit_it_boards.py --provider greenhouse --limit 23
python scripts/audit_it_boards.py --provider smartrecruiters --limit 11
```

The audit prints provider-listed candidate counts, global listings (including
non-IT roles), and a sampled India-location count. None of these counts equals
stored or positively verified-open jobs. The SmartRecruiters sample is capped
at the first 100 rows per candidate, so its India count is a sample only.

When authorized to update the intended database, the existing
`Discover permitted career boards` GitHub workflow performs guarded discovery,
then ingests enabled sources due for refresh, verifies recent rows, and records
verified hiring counts. This branch is a draft; default-branch schedules are
not turned on merely by pushing it. Review and merge only after release gates
and actual hosted account checks. Alternatively an authorized owner can run
the workflow manually on the feature branch with existing repository secrets;
that is a database-changing action and must target the intended project.
No production row, credential, or schedule was changed in this increment.

## Live API audit (December 22, 2026)

34 candidate requests were audited without database writes. Nine employers
returned matching organization identities and valid public lists: ServiceNow,
Experian, Devoteam, Sutherland, Western Digital, Workato, Sumo Logic, CircleCI
and Grafana Labs. Their provider-reported totals sum to 2,415 worldwide
listings across all occupations. 586 sampled list rows included 36 India-
tagged entries (not necessarily IT). A second country-filtered read returned 74 India-listed vacancies across four successful SmartRecruiters boards; Experian failed that second read and is not counted. The remaining candidates did not meet
the admission gate on this run; no claim of inability to access them forever.

Stripe's public Greenhouse list was also exercised through the ingestion
adapter (733 listed IDs, 733 normalized HTTPS application rows, 139 title-
classified IT rows, 6 explicit India IT rows). These are live read-only
observations, not stored/confirmed-open catalog counts.

Previously, publication age alone could mark a vacancy expired even if the
public board still listed it. All four ATS adapters now retain listed records
as active candidates regardless of age; source age remains separate and health
verification determines confirmed availability. Tracking parameters in duplicate
URLs are ignored without discarding different job IDs or job-specific fragments.

## Verification and limitations

A provider can have a public list yet not include all roles on LinkedIn/Naukri,
and some employers don't expose a permitted machine-readable feed. No claim
of every job, 10,000/day, or 1,000 confirmed-open roles is made. The actual
stored confirmed-open count depends on a hosted ingestion + verification run.
