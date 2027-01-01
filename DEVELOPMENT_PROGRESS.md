# Grow Track development progress

## Apps Script mail — 2026-12-22

Optional recruitment mail sync is on `feat/grow-track-ux-foundation-20261214`. It uses a user-installed Apps Script with Gmail read-only scope and a revocable credential stored in Apps Script user properties. The service role is not in the script. Signed requests go to `/api/agents/mail-ingest`. Ambiguous messages stay in the Settings review list and do not change application status. Gmail OAuth is still not connected. No authorized mailbox sync has succeeded. Setup is in `docs/APPS_SCRIPT_SETUP.md`.

## Milestone F — in progress, 2026-12-21

Branch `feat/grow-track-ux-foundation-20261214`. Remote commit `555c24c` already added the fixture Playwright suite, local PDF extraction, reminder timezone handling, and `.github/workflows/grow-track-checks.yml`. That checks workflow succeeded: https://github.com/jeffybrailin/job-tracker-app/actions/runs/50853241057. It does not ingest jobs.

Acceptance score after counting that suite: 32 / 40 = 80%. Beta gates stay 5 / 10 = 50%.

Still open: hosted onboarding and reminder saves (partial), 1,000 confirmed-open vacancies, 100 hiring organizations, 50 startup and 30 research sources, default-branch schedules (blocked until PR #1 is merged), Gmail and email delivery (blocked; `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are absent), and a verified production host. Setup steps are in `docs/EXTERNAL_SETUP.md`.

A permitted board sync (`python scripts/fetch_jobs.py --kind boards`) finished locally with exit 0 and no failed sources in the log. After it, stored jobs were 7,465 and confirmed open stayed 54. Organizations stayed 47. Enabled sources stayed 41. Details are in `docs/PROJECT_STATUS.md`.

## Milestone E — 2026-12-21

Branch `feat/grow-track-ux-foundation-20261214`. Health work is `f6dbbd0`. Product work is `05508a7`. Both sit on `64be24a`. The full matrix, the 40-criterion score, and the catalog counts are in `docs/PROJECT_STATUS.md`.

Completed on this branch:

- Provider-specific health checks for Greenhouse, Lever, Ashby, and SmartRecruiters. Custom Greenhouse domains use `external_id` (`greenhouse:board:id`). A live provider listing can confirm open when the HTML page is unusable. HTTP 200, HTTP 404, timeouts, and captcha still do not close a vacancy by themselves.
- Discovery probes no longer disable a source. `should_disable_source` returns false.
- Local health pilot. First run checked 98. Follow-up checked 20. Stored result: 116 jobs have a health timestamp, 54 confirmed open, 1 confirmed closed, 61 requires review, 6,715 never checked. See the status doc for the evidence sample.
- Geist, Plus Jakarta Sans for the wordmark, and Geist Mono. Dashboard titles are 28px. Overview no longer leads with metric cards.
- Optional onboarding, deterministic recommendations, and a Settings page with in-app reminders. Email delivery is not configured. Gmail is not connected.
- Tests after the final health-selection and Suspense edits: JavaScript 48 pass, Python 34 pass, `npx tsc --noEmit` pass. Lint and `npm run build` passed earlier in the session, before those last edits. The production build was not repeated after the Suspense wrappers.

Not done, and not counted as done:

- GitHub schedules still run “Sync India jobs” from `main`. The new sync and verification workflows are on this branch only. Do not merge until that release is reviewed. Latest old-fetcher run: https://github.com/jeffybrailin/job-tracker-app/actions/runs/50730409987
- Coverage targets are missed: 54 confirmed open, 47 organizations, 41 enabled sources, 10 research internships.
- Onboarding save and reminder create were not submitted on the live account. Playwright is not installed.
- No new migration. No application row was modified. No Docker. The database was not reset.

Score: 29 / 40 criteria pass = 72.5%. Before this milestone the same list was 19 / 40 = 47.5%. Beta-launch gates: 5 / 10 = 50%.

Home queues, 2026-12-21: Overview now includes saved roles closing within 14 days, unread followed-organization notices, and newly listed openings from followed organizations. Open reminders due within 14 days appear when they exist. Empty sections stay hidden. The signed-in account had no matching rows, so those sections stayed hidden at 1440 and 390. Selection is covered by `src/lib/home-queues.test.ts`. Application status was not written.

Next action: review and merge this branch into the default branch when the release is approved, so the new ingestion and verification workflows actually schedule. Until then, health checks stay manual. The first Milestone F gap that is still open is inline resume upload inside onboarding. Gmail still needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Milestone C is implemented on hosted Supabase as of 2026-12-15 and is committed on `feat/grow-track-ux-foundation-20261214`. The research rows below were fetched from official pages and the public CERN SmartRecruiters API. The hosted database is Supabase project Job-tracker-app, ref `dnowwxovvgnqvtjlldmm`.

Milestones A and B are in this same working tree. A is the opportunity registry. B is the permitted board ingestion. C stores research programs in that same `public.jobs` table. No second database was added.

## Architecture

`public.jobs` remains the opportunity table. Application rows still point at `applications.job_id`. New facts are nullable. The ingester omits a field when the source did not state it, except `country` on an official program page and `posted_at`, which must be sent because the column is not nullable. A later sync keeps the stored `posted_at` and appends a deadline change to `field_provenance.deadline_history` (last 8).

`discovered_at` defaults to `now()` for new inserts. The ingester does not send it, so updates keep the original stored time. `published_at` is sent only when the provider states a first publication time.

`public.sources` is the registry. Signed-in users can read organizations, sources, and source runs. They cannot write them. There is no administrator column and no write UI for ordinary users. Source changes go through `scripts/manage_sources.py` and `scripts/discover_organizations.py --research-only`. A source can be enabled only when `terms_review_status` is `permitted`.

`scripts/fetch_jobs.py --kind boards` reads enabled permitted Greenhouse, Lever, Ashby, and public SmartRecruiters boards. `--kind research` reads official program pages and student-program boards only. One source failing does not stop the others, does not disable the source, and does not delete listings. Health becomes `down` only after five consecutive failures. A run that is already `running` and started within two hours is skipped.

Greenhouse and Ashby send `If-None-Match` and treat HTTP 304 as unchanged. Official pages are HTTPS only, reject a redirect to another host, and stop at 1,000,000 bytes. Upserts are grouped by the exact set of keys in each row. An official page sync is not a complete board read, so a new cycle does not mark the previous cycle removed.

Search is server-side in `searchJobs`, 40 rows per page. India is the default city for jobs. Research, fellowships, scholarships, summer, funding, visiting, university, and international use all stored locations unless the user picks a city. Category chips do not carry the previous category's default city into the next category.

"Open on the source" is shown only when `verification_status` is `verified_source`, `listing_status` is `open`, the row is not stale, and `last_verified_at` is set. A research page with no deadline stays `unverified` and shows "Needs verification". A past deadline stays closed even if the page also says applications are open. That conflict is stored and shown on the detail page.

## Milestone C pilot checked on 2026-12-15

Read-only recount on `dnowwxovvgnqvtjlldmm` after the last research sync. No fictional rows were inserted.

| Fact | Count |
| --- | --- |
| Jobs stored | 6820 |
| Active and not removed or closed | 5744 |
| Country India | 353 |
| Another stated country | 4187 |
| Country not stated | 2280 |
| Enabled sources with health ok | 41 |
| Research records from this pilot | 32 |

The 32 research records are 28 public CERN student postings plus four official program pages.

| Record | Country | Listing | Funding | Deadline | India eligibility |
| --- | --- | --- | --- | --- | --- |
| 28 CERN student postings, Geneva | Switzerland | open, verified | two summer programs say accommodation; the others do not state funding | not stated on the public posting | not stated |
| KAUST Visiting Student Research Program, Thuwal | Saudi Arabia | open, verified | fully funded, stipend 1000 USD, travel and accommodation stated | rolling | not stated |
| Mitacs Globalink Research Internship | not stated | unverified | stipend mentioned, amount not stated | not stated | not stated |
| Caltech SURF, Pasadena | not stated | unverified | not stated | not stated | not stated |
| RIKEN Early Career Leaders, Wako | Japan | closed, needs review | not stated | 2026-07-09, already past | not stated |

Open with current evidence: 29 (the 28 CERN postings the public API still returns, plus KAUST, which describes applications as year-round). Unverified, no application window: 2 (Caltech, Mitacs). Closed historical: 1 (RIKEN). Named countries on these rows: Switzerland, Saudi Arabia, and Japan. Caltech and Mitacs do not name one country in the checked text, so country stays empty. No row in this pilot states that Indian applicants are accepted or excluded.

Explore filters that were checked against this catalog:

| View | Matching rows |
| --- | --- |
| Research, active | 8 (the pilot research internships that are not stale, plus board internships already typed research internship) |
| Research, country Switzerland | 2 CERN summer programs |
| Fully funded | 1 (KAUST) |
| Visiting | 1 (KAUST) |
| University research | 2 (KAUST and Caltech) |
| International, active, page 2 | 3297 total |
| Search CERN, all locations | 28 |
| RIKEN, active | 0 |
| RIKEN, include older roles | 1, shown as closed |

## Sources activated

These five sources were fetched, phrase-checked or name-checked, registered, and synced. Each is enabled, `terms_review_status` permitted, health ok, and consecutive failures 0.

- `smartrecruiters:CERN`, public destination only, student programs. Company name starts with CERN. 28 postings stored.
- `official_page:kaust-vsrp`, https://admissions.kaust.edu.sa/study/internships
- `official_page:mitacs-globalink`, https://www.mitacs.ca/our-programs/globalink-research-internship-students/
- `official_page:caltech-surf`, https://sfp.caltech.edu/undergraduate-research/programs/surf
- `official_page:riken-ecl`, https://www.riken.jp/en/careers/programs/index.html

That is 5 functioning sources, not 30, and 4 announcement pages, not 15. The shortfall is because guessed program URLs, hub pages, blocked pages, and pages without a dated call were not registered.

Checked and not registered: CERN's separate summer homepage (the SmartRecruiters posting is the record; a vague "end of January" was not turned into a date), guessed ETH, EPFL, A*STAR, TIFR, and EMBL internship URLs that returned 404, EMBL jobs returning 429, IST Austria, Max Planck, and INRIA failing TLS verification, NUS blocked by Incapsula, and EURAXESS because it is not a public read API. ETH jobs, the DAAD scholarship directory, Helmholtz careers, and IISc admissions are hubs, not one program. OIST's program page did not expose the announcement text. A RIKEN JRA window of "mid-September to mid-October" has no year and was not stored as 2027. Accelerator and venture portfolios from Milestone B stay inactive. No unofficial directory was scraped.

## Milestone B catalog, still in the same database

Enabled boards remain the Milestone B set plus CERN: Greenhouse affirm, airbnb, asana, brex, cloudflare, coinbase, databricks, datadog, discord, dropbox, druva, elastic, figma, gitlab, gomotive, groww, gusto, hackerrank, inmobi, instacart, intercom, mongodb, pinterest, reddit, robinhood, slice, stripe, turing, twilio; Lever palantir and spotify; Ashby linear, notion, ramp, vercel; SmartRecruiters `smartrecruiters` and `CERN`. Spotify returned an empty HTTP 200 and stays enabled. Disabled after HTTP 404, jobs kept: Greenhouse razorpay, postman, browserstack, freshworks, atlassian; Lever netflix. Do not re-enable those from a guessed token. Intercom's board name is Fin. gomotive's name is Motive.

## What is not claimed

This is not comprehensive coverage. Indian institute pages (IITs, IISc, IISERs, TIFR, CSIR, ISRO, DRDO) were not activated in this pilot because a checked page was a hub, a guessed URL, or did not expose a current announcement. Gmail is not connected. It still needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Reminders and a Settings page are not implemented. There is no LinkedIn scrape, no Naukri scrape, and no production deploy. Email alerts are not sent because no email provider is configured. In-app alert matching still only considers roles posted within 7 days, so a deadline change on an older row does not notify. Figma Product Support Specialist stays Applied. Stripe and Zoho stay Saved. The browser check also saved RIKEN as Saved and recorded Caltech SURF and KAUST as Application started, because those official pages were opened from the track action. Neither was marked Applied.

`origin/main` still runs the old fetcher every six hours (`python scripts/fetch_jobs.py` with no `--kind`). That copy can rewrite experience and city. The new workflows are on this branch only. GitHub runs schedules from the default branch, and this branch was not merged. The new research workflow has not executed on GitHub.

## Checks

- `npm run lint` passed.
- `npx tsc --noEmit` passed.
- `npm test`: 31 passing.
- `npm run build` passed on Next.js 16.5. The detail route is `/dashboard/live-jobs/[id]`.
- `python -m unittest ingest.test_rules` from `scripts`: 26 passing, including funding, injection, annual cycles, closed conflicts, and program-window fields.
- Explore was checked signed in at 1440 and 390, light and dark. Research, Switzerland, fully funded, visiting, university, international page 2, CERN search, and the closed RIKEN row behaved as the table above. KAUST's official page loaded. Save on the save form stored RIKEN as Saved. The track action stored Application started and did not mark Applied.
- Advisors still warn about `public.rls_auto_enable`, leaked-password protection, and `auth.uid()` init plans on older tables. New policies use `(select auth.uid())`.

## Database changes

Applied on `dnowwxovvgnqvtjlldmm`. Milestone C added no new migration.

- `20261215053517_opportunity_registry.sql`
- `20261215064604_discovered_at_default.sql`
- `20261215065724_correct_internship_word_boundary.sql`

Do not edit or reapply those files.

## Commands

```powershell
python scripts/discover_organizations.py --research-only
python scripts/fetch_jobs.py --kind research
python scripts/fetch_jobs.py --kind boards
```

Run them from the repository root with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the environment or `.env.local`. Do not run the full organization discovery. A 404 from that probe disables a board.

## Credentials

Local scripts read `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL`, plus `SUPABASE_SERVICE_ROLE_KEY`, from the environment or `.env.local`. GitHub Actions uses secrets with those same two names. The service role is not referenced by client components. Gmail still needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. No email provider is configured.

## Milestone D audit, 2026-12-15

The branch was `feat/grow-track-ux-foundation-20261214` at `518fcb0` before this work, with a clean tree and draft PR #1. What was already real: application status transitions through `apply_application_transition`, Explore search with server pagination of 40, Resume Studio estimates, in-app alert rules, and the research pilot above. What was not real yet: a separate availability state, link health, or a scheduled check of application URLs. The bookmark review was four text buttons and a long explanation. Email delivery is still not configured. Reminders and Settings are still not pages.

## Competitor gaps

Reviewed in public positioning, not copied. JobsInternshipsWale's hiring-this-week page, checked 2026-12-15, groups companies that opened roles in the last 7 days (it said 127 companies and 813 roles). It does not show whether each application link still resolves, and it does not keep a person's own application when the posting later closes. Wellfound, LinkedIn Jobs, Indeed, YC Work at a Startup, Internshala, Simplify, and Handshake each cover a slice: startup profiles, professional search, broad aggregation, YC startups, India internships, application autofill, or campus recruiting. A person using them still has to notice a dead link, tell a closed vacancy from a page that merely failed to load, and keep their own applied or saved status when the employer takes the posting down. Grow Track's difference is that availability and the user's application status are stored separately, and a background check records evidence.

## Opportunity health

Migration `20261215125905_opportunity_health` is applied on `dnowwxovvgnqvtjlldmm` and recorded in `supabase_migrations.schema_migrations`. It adds nullable health columns on `public.jobs` and tables `opportunity_health_runs`, `opportunity_health_checks`, `opportunity_notices`, and `organization_follows`. RLS is on. Runs are service-role only. Notices can be read and marked read by the owner. Follows are owner insert and delete. Existing application rows were not rewritten.

`scripts/verify_opportunities.py` is the Grow Track Opportunity Health Agent. It checks HTTPS URLs, blocks private, loopback, link-local, and metadata targets, unwraps DNS64 `64:ff9b::/96` and then checks the embedded IPv4, caps the body at 200 KB, and does not submit forms. A closed or expired result is stored only from an explicit closure phrase or a passed deadline that the page does not contradict. A timeout, 403, 404, 500, or CAPTCHA does not close the vacancy. A stored `field_provenance.deadline_conflict` stops an expired result from hiding the row again.

Two local runs on 2026-12-15 checked 10 distinct stored opportunities. Link health now: 7 working, 1 suspicious redirect (Figma), 2 still needing verification. Availability for all 10 is `requires_manual`. None were marked open, closed, or expired by these checks. RIKEN stayed a conflict: the page says applications are open and the stored deadline is already past. Its listing stays closed and stale. The agent's GitHub workflow is on this branch only and has not run on GitHub.

Application rows were not changed by the agent. At the time of the check, Figma and RIKEN and Stripe were Saved, and Zoho, Caltech, and KAUST were Application started. Figma had already been moved from Applied to Saved by a user correction at 12:02 UTC, before the health run.

## Product surface

Manrope is the interface font, Newsreader is used for page titles, and IBM Plex Mono is used for compact metadata. Light surfaces are warm stone. Dark surfaces are layered charcoal. The accent is teal and is used for actions and status, not for every card. Theme preference stays in `grow-track-theme`.

Save, open, confirm, and more actions are icon buttons with tooltips and accessible names on Overview, Applications, Explore, and the opportunity page. Confirm opens "Did you submit your application?" and only "Yes, submitted" records Applied. Opening the official site still uses the existing started transition. A closed or removed stored listing shows a warning and leaves the application status as it is.

Explore search, freshness, availability, arrangement, and deadline filters are server queries. Organizations are a stored directory at `/dashboard/organizations`. A company is not described as hiring unless a health check left a verified open or closing-soon role. Referral help links to LinkedIn search and saves only a contact the user types. In-app notices say that email is not configured.

## Checks, 2026-12-15

`npm run lint` and `npx tsc --noEmit` exited 0. `npm test` passed 41 tests, including `health.test.ts`. `python -m unittest ingest.test_rules` from `scripts` passed 31 tests. `npm run build` exited 0 on Next.js 16.5.0. The build includes `/dashboard/organizations`. The Milestone C check counts above are unchanged.
