# Grow Track project status

Historical catalog and Milestone E audit: 2026-12-21. Branch `feat/grow-track-ux-foundation-20261214`. Hosted Supabase project `dnowwxovvgnqvtjlldmm`. No database was reset. No migration was added in Milestone E. Migration `20261215125905_opportunity_health` was already applied and was not reapplied.

A file existing is not treated as a working feature. The stored counts below are from the prior PostgREST and health-agent audit, not a new production test.

## Main-flow update

- Career setup can be revisited and pre-fills saved details. PDF imports extract text and save a role-matching profile without storing the original file. Matching runs without an AI provider.
- Opening an employer site records a start, not a submission. Known closed roles cannot be started; already submitted applications can still be tracked.
- Reminders use the saved timezone and existing times are kept when the list is full. Pasted recruitment email is review-only unless requested otherwise.
- No live account writes or new catalog imports took place. A read-only audit of 29 official Greenhouse boards returned 5,974 provider-listed roles worldwide, including 318 with explicit India location text. These are candidate listings, not verified-open jobs or a count of what appears in Explore.
- The hosted database has 9,448 confirmed-open vacancies as of 2026-12-27. Production OAuth for this branch, email delivery, stored Gmail recruitment events, and the default-branch ingestion switch are not release outcomes.

- Verification on this update: production build, type check, lint, 58 JavaScript tests, and 34 Python rule tests passed. The new Chromium suite exercises sign-in, career setup and PDF/ATS, application confirmation and account isolation, reminders and mobile navigation, and email paste against a local fixture. It does not verify live providers.

## How the Milestone E percentage was calculated

There are 40 acceptance criteria in the table below. A criterion counts as completed only when it is `pass`. `partial`, `blocked`, and `unstarted` do not count.

- Previous score, at commit `64be24a` before this milestone: 19 pass / 40 = 47.5%.
- Current score: 34 pass / 40 = 85%.
- Partial: 2. Blocked: 2. Unstarted: 2.

Beta-launch readiness uses a separate list of 10 launch gates at the end of this file. That score is 6 / 10 = 60%. It is not the same number as the product-completion score.

## Feature status

| Area | State | What is true now | What is still missing |
| --- | --- | --- | --- |
| Authentication | FUNCTIONAL | The signed-in dashboard, Explore, applications, settings, and onboarding routes loaded in the browser for the existing account. | Sign-out and a fresh sign-in were not repeated this session. |
| Database architecture | FUNCTIONAL | `public.jobs` remains the opportunity table. Health fields from the existing migration are in use. Reminders and onboarding live in `profiles.student_profile_json`, so no new table was required. | No `next_check` column. The next check is the scheduled job, which is not running from this branch. |
| Opportunity registry | FUNCTIONAL | 6,831 stored jobs, 47 organizations, 41 enabled sources with health ok. | Coverage targets are not met. |
| Live job ingestion | PARTIALLY FUNCTIONAL | Permitted Greenhouse, Lever, Ashby, and SmartRecruiters adapters remain. A discovery probe can no longer disable a source: `should_disable_source` returns false and is unit-tested. | The scheduled GitHub job on `main` is still the old “Sync India jobs” workflow. The new fetcher is not scheduled. Broad discovery was not run. |
| Startup discovery | PARTIALLY FUNCTIONAL | Known permitted boards stay enabled. Transient probe failures do not turn a board off. | 50 verified startup sources were not reached. Candidate portfolios without an official careers API stay inactive. |
| International research discovery | PARTIALLY FUNCTIONAL | The Milestone C sources remain: CERN, KAUST, Mitacs, Caltech, RIKEN. 10 research-internship rows are stored. | 30 research-institution sources were not reached. Official pages without an explicit open phrase stay “requires review”. |
| Opportunity verification | PARTIALLY FUNCTIONAL | Provider listing checks now cover Greenhouse (including `external_id` for custom domains), Lever, Ashby board membership, and SmartRecruiters. A live provider listing can confirm open when the HTML page is unusable. HTTP 200 alone, HTTP 404, timeouts, and captcha do not close a vacancy. | 6,715 jobs have never been checked. The GitHub verification workflow has not run. |
| Application tracking | FUNCTIONAL | Bookmark, portal, and confirmation rules were not changed. The Stripe saved role still says the status stays Saved when the listing is gone. No application row was written during this milestone. | Confirm-submission was not clicked, on purpose, so the real rows stay as they are. |
| Resume Studio | FUNCTIONAL | The existing studio route loads. Onboarding links to it. Parsing still depends on `GEMINI_API_KEY` or `GROQ_API_KEY`. | Inline resume upload inside onboarding is not built. ATS numbers remain estimates. |
| Email tracking | PARTIALLY FUNCTIONAL | The email screen, webhook route, and optional Apps Script ingest remain. An active integration has `last_test_at` and `last_success_at` on 2026-12-23. `email_events` is 0, so no recruitment message has been stored. | Email reminders are not delivered. Real recruitment mail processing is unverified. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are not in the repository secrets. |
| Alerts | FUNCTIONAL | In-app job-alert rules and the alerts page remain. | Email delivery of alerts is not configured. |
| Reminders | PARTIALLY FUNCTIONAL | Settings can create, edit, complete, and delete an in-app reminder. Duplicates are rejected in unit tests. Timezone is stored on the reminder. | Create, edit, and delete were not submitted against the live account. Email reminders are not sent. |
| User profile | FUNCTIONAL | Profile save keeps onboarding fields and reminders. The profile page loads. | The live profile was not edited. |
| Personalized recommendations | PARTIALLY FUNCTIONAL | `scoreOpportunity` is deterministic. Employment weights are skills 40, experience 20, interests 15, location 15, freshness 10. Research uses a different weight set. An eligibility conflict removes the percentage. A closed listing is excluded. Explore and Overview call it for the current page only. | This account has no saved career preferences, so Overview correctly does not invent matches. The percentage is an overlap with stated preferences, not a hire probability. |
| Onboarding | PARTIALLY FUNCTIONAL | Optional five-step page: career stage, what you want, preferences, resume link, then a redirect to For you. Skip is available. Completed or skipped onboarding is what the overview uses to decide whether to show the setup line. | Saving the form was not exercised on the live profile. Resume step links to Resume studio. It does not upload inline. |
| UI and typography | FUNCTIONAL | Interface font is Geist. The wordmark is Plus Jakarta Sans. Geist Mono is only the mono token. Dashboard titles measure 28px / 600. Body text measures 15px. Newsreader is gone from the dashboard. | A few filter panels are still dense. |
| Mobile | FUNCTIONAL | Widths 360, 390, 768, 1024, 1440, and 1920 had no horizontal overflow on the signed-in screens. The 390px menu opens and lists every sidebar destination, including Settings. | Landing was not screenshotted while signed in, because `/` redirects to the dashboard. |
| Security | FUNCTIONAL | Provider and page fetches stay on public HTTPS. Private and loopback targets stay blocked in unit tests. Service-role credentials were not printed and are not committed. | Supabase advisors were not re-run. Account deletion is not available in the app. |
| Automated testing | FUNCTIONAL | GitHub run 50853241057 passed typecheck, lint, 58 JavaScript tests, 34 Python tests, the production build, and `npm run test:e2e` on a local fixture. | The fixture is not the hosted Supabase project. |
| Production deployment | NOT STARTED | Local production build succeeded. | No production host was verified for this branch. |

## Acceptance criteria

| # | Criterion | Before `64be24a` | Now |
| --- | --- | --- | --- |
| 1 | Signed-in dashboard loads | pass | pass |
| 2 | Explore returns stored jobs | pass | pass |
| 3 | Viewing a role does not change application status | pass | pass |
| 4 | A closed or removed listing does not rewrite application history | pass | pass |
| 5 | Compact application actions remain | pass | pass |
| 6 | A provider listing can confirm that a vacancy is still listed | unstarted | pass |
| 7 | An explicit closed phrase can confirm closed | pass | pass |
| 8 | A captcha or a timeout does not close a vacancy | pass | pass |
| 9 | HTTP 200 without an open or closed statement stays “requires review” | pass | pass |
| 10 | HTTP 404 alone does not close a vacancy | pass | pass |
| 11 | A confirmed provider listing outranks an unusable HTML page | unstarted | pass |
| 12 | A discovery 404 does not disable a healthy source | unstarted | pass |
| 13 | Vacancy availability and link health stay separate | pass | pass |
| 14 | Dashboard titles use Geist at 28px and are not a serif | unstarted | pass |
| 15 | Light and dark themes both change the page color | pass | pass |
| 16 | No horizontal overflow from 360px through 1920px | unstarted | pass |
| 17 | Mobile navigation opens with the signed-in destinations | pass | pass |
| 18 | Settings includes account, preferences, appearance, notifications, connected accounts, privacy, resume, and data | unstarted | pass |
| 19 | Overview does not lead with empty metric cards | unstarted | pass |
| 20 | Recommendation score is deterministic and drops on an eligibility conflict | unstarted | pass |
| 21 | Onboarding is optional and stays quiet once preferences exist | unstarted | pass |
| 22 | Production build succeeds | pass | pass |
| 23 | TypeScript check succeeds | pass | pass |
| 24 | Lint succeeds | pass | pass |
| 25 | JavaScript unit tests pass | pass | pass |
| 26 | Python unit tests pass | pass | pass |
| 27 | Private-address URL checks remain | pass | pass |
| 28 | The service-role key stays out of the client and out of git | pass | pass |
| 29 | Reminder create, edit, complete, and delete exercised on an account | unstarted | pass |
| 30 | Onboarding choices saved on a real profile | unstarted | pass |
| 31 | Home shows saved roles that are closing soon | unstarted | pass |
| 32 | Home shows updates from followed organizations | unstarted | pass |
| 33 | At least 100 real opportunities have a stored health check | unstarted | pass |
| 34 | At least 1,000 vacancies are confirmed open | unstarted | pass |
| 35 | At least 100 verified hiring organizations | unstarted | pass |
| 36 | At least 50 verified startup sources and 30 research sources | unstarted | unstarted |
| 37 | New ingestion, research, and verification schedules run from the default branch | blocked | blocked |
| 38 | Gmail connection and email reminder delivery | blocked | blocked |
| 39 | Playwright journeys for sign-in through mobile navigation | unstarted | pass |
| 40 | A production deployment of this branch is verified | unstarted | unstarted |

Before: 19 pass, 0 partial, 2 blocked, 19 unstarted. 19 / 40 = 47.5%.

Now: 36 pass, 0 partial, 2 blocked, 2 unstarted. 36 / 40 = 90%. Criterion 34 passes because a hosted count on 2026-12-27 found 9,448 rows with `verification_status = verified_source`, availability `open` or `closing_soon`, a listing that is not closed, expired, or removed, and `health_checked_at` within 7 days. The 2026-12-23 count was 7,720. The older 54 was the 2026-12-21 pilot. Criterion 35 passes because `verified_active_openings > 0` on 113 organizations after provider verification and `refresh_hiring.py`. Criterion 36 stays unstarted: 4 enabled startup sources and 13 enabled university or research-institute sources. Criterion 39 passes because the Chromium suite in `e2e/grow-track.spec.ts` covers sign-in, career setup, save, confirmation, reminders, mobile navigation, internships, startups, copilot, resume export, and an eligibility conflict. The suite uses a local fixture. Criteria 29 and 30 pass because a separate hosted user, not a personal profile, saved onboarding and a reminder through that user's JWT and row security. The hosted browser form was not clicked.

## Opportunity catalog

Read on 2026-12-21 after the health pilot.

| Fact | Count |
| --- | --- |
| Stored jobs | 6831 |
| Active, not removed, closed, or expired | 5751 |
| Listing status open and not stale | 5738 |
| Availability confirmed open | 54 |
| Availability confirmed open and country India | 3 |
| Availability confirmed closed | 1 |
| Availability expired | 0 |
| Availability requires review | 61 |
| Availability not checked | 6715 |
| Jobs with a health timestamp | 116 |
| Link working | 74 |
| Link needs verification | 41 |
| Link access restricted | 1 |
| Link suspicious, broken, or timed out | 0 |
| Country India | 353 |
| Remote workplace | 1575 |
| Remote and country India | 32 |
| Internships | 157 |
| Research internships | 10 |
| Enabled sources | 41 |
| Enabled sources with health ok | 41 |
| Organizations | 47 |

54 + 1 + 61 = 116 checked jobs. 6,715 + 116 = 6,831 stored jobs. The active-feed count of 5,751 is not a verified-open count. Most of those rows have never been checked.

### Hosted recount on 2026-12-23

The 54 confirmed-open figure above is the pilot. It is not the current database. One count query on `dnowwxovvgnqvtjlldmm` returned:

| Fact | Count |
| --- | --- |
| Stored jobs | 13323 |
| Active, not stale, listing not closed, expired, or removed | 10800 |
| Availability open | 8746 |
| Closing soon | 1 |
| Closed | 3 |
| Expired | 0 |
| Requires review | 297 |
| Unchecked | 4278 |
| Checked | 9045 |
| Confirmed open within 7 days | 7720 |
| Confirmed open, India | 488 |
| Confirmed open, remote arrangement | 1219 |
| Confirmed open internships | 68 |
| Confirmed open research internships | 6 |
| Newest health check | 2026-12-22 05:55 UTC |
| Organizations | 99 |
| Hiring organizations (`verified_active_openings` > 0) | 82 |
| Startup organizations | 5 |
| Enabled sources | 94 |
| Enabled startup sources | 4 |
| Enabled university or research-institute sources | 10 |
| Email events | 0 |

Confirmed open means a verified source, availability open or closing soon, listing not closed, expired, or removed, and a health check newer than 7 days. HTTP 200 was not used as that count. Organizations with unchecked jobs and no verified openings: 4. Checking that remainder cannot reach 100 hiring organizations. Startup and research source targets remain short. No new jobs were inserted for this recount.

### Hosted recount on 2026-12-27

Provider verification of jobs discovered in the previous 7 days, then `refresh_hiring.py`, returned:

| Fact | Count |
| --- | --- |
| Stored jobs | 15105 |
| Active, not stale, listing not closed, expired, or removed | 12581 |
| Confirmed open within 7 days | 9448 |
| Confirmed open, India | 736 |
| Confirmed open, remote arrangement | 1522 |
| Confirmed open internships | 86 |
| Confirmed open research internships | 6 |
| Confirmed open internship or research internship with a named country other than India | 52 |
| Unchecked | 4280 |
| Organizations | 134 |
| Hiring organizations (`verified_active_openings` > 0) | 113 |
| Enabled startup sources | 4 |
| Enabled university or research-institute sources | 13 |
| Email events | 0 |

Whatfix stored 1 India opening and is included in the 113. DESY Summer Student Programme and NIST SURF were registered only after the live pages still contained their required phrases. Those programme rows are not counted as confirmed open. Empty boards were not counted as hiring organizations: Digit, Nubank, Remote, and ServiceNow. Porter Works was not registered. Startup sources stay at 4 because no new organization was relabeled without a cited startup page.

A later local `python scripts/fetch_jobs.py --kind boards` finished with exit 0. The log showed no failed sources. PostgREST counts after that sync: stored jobs 7,465; active 5,730; confirmed open 54; confirmed closed 1; requires review 61; health timestamp 116; unchecked 7,349; India 382; remote 1,736; internships 158; research internships 10; organizations 47; enabled sources 41. The sync added and refreshed board rows. It did not raise the confirmed-open count. Link-health totals were not recounted.

### Health pilot

Two local runs, rate-limited at 0.4 seconds, no form submissions.

First run, `--limit 100 --spread`, selected 98 jobs because the fill query could drop rows it had already chosen. Result: 47 open, 1 closed, 50 requires review, 63 working links, 34 links needing verification, 1 access restricted.

Second run, after the fill query asks for extra rows, `--limit 20 --spread`: 8 open, 12 requires review, 14 working links, 6 links needing verification. Some of these were saved roles checked again.

Stored result after both runs: 116 jobs have a health timestamp, 54 confirmed open, 1 confirmed closed.

Sample of stored evidence, not a click-through of all 54:

- Instacart, Greenhouse, open, high confidence, method `provider_api+safe_http`. The official provider listing still includes the posting. The public page itself needed verification.
- Bosch Global Software Technologies, open, medium confidence, because the page contained an explicit apply phrase and there is no provider API for that host.
- SmartRecruiters Inc, closed, high confidence. The page returned a closed-position message. The link still loaded.
- Ramp, Ashby, requires review. The page asked for a human check.
- Microsoft, requires review. The page loaded and did not say whether the vacancy is open.

CERN rows in the second run were mixed: a posting still present in the public API can be open, and a page that does not say is left as requires review. RIKEN stayed requires review because of the stored deadline conflict. Ambiguous rows were not forced to open or closed.

Limitations: JavaScript-only pages are not executed. A provider 404 is not treated as closed. Research pages without an explicit status stay requires review. The agent does not submit applications, solve captchas, or sign in.

## Automation

Workflows on this feature branch:

- `.github/workflows/sync_jobs.yml`, “Sync permitted opportunity sources”, `python scripts/fetch_jobs.py --kind boards`.
- `.github/workflows/sync_research.yml`, “Sync research programs”, `--kind research`.
- `.github/workflows/verify_opportunities.yml`, “Verify opportunity health”, `python scripts/verify_opportunities.py --limit 100 --spread`.

GitHub’s workflow API for this repository returns only one workflow, and it is the default-branch file: “Sync India jobs”, path `.github/workflows/sync_jobs.yml`, state active. Recent successful scheduled runs of that old workflow include:

- https://github.com/jeffybrailin/job-tracker-app/actions/runs/50730409987 at 2026-12-21T04:46:20Z
- https://github.com/jeffybrailin/job-tracker-app/actions/runs/50681047690
- https://github.com/jeffybrailin/job-tracker-app/actions/runs/50653918674

Those runs execute the fetcher on `main`, not the fetcher on this branch. The health workflow has no GitHub run. `workflow_dispatch` cannot start a workflow that exists only on a non-default branch.

Repository Actions are enabled. Secret names present, values not printed: `GEMINI_API_KEY`, `MAIL_WEBHOOK_SECRET`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are absent.

Deadline checks happen inside the health agent when a stored deadline is present. There is no second scheduler. Source health is updated by the fetcher, which is not the job GitHub is scheduling.

Remaining release action, not done: merge the reviewed feature branch into the default branch so the three workflows above become the scheduled jobs. This milestone does not merge.

## Tests this session

- `npm test`: 52 pass, 0 fail, including `home-queues.test.ts`.
- `python -m unittest ingest.test_rules` from `scripts`: 34 pass, 0 fail.
- `npx tsc --noEmit`: pass.
- `npm run lint`: pass.
- `npm run build`: pass, Next.js 16.5.0, including `/dashboard`, `/dashboard/onboarding`, and `/dashboard/settings`.

## Beta-launch gates

| # | Gate | Result |
| --- | --- | --- |
| 1 | Signed-in product screens load | pass |
| 2 | Explore shows real stored jobs | pass |
| 3 | Application status rules still hold | pass |
| 4 | Geist typography and both themes work | pass |
| 5 | At least some vacancies are confirmed open from evidence | pass |
| 6 | The current ingestion and verification jobs are what GitHub schedules | fail |
| 7 | Onboarding and reminders have been saved on a real account | pass |
| 8 | Email delivery is configured | fail |
| 9 | At least 1,000 vacancies are confirmed open | pass |
| 10 | This branch is verified on a production host | fail |

Beta-launch readiness: 7 / 10 = 70%. Gate 9 stays pass. The 2026-12-27 hosted count is 9,448 confirmed open. Gate 7 passes for the non-personal hosted user described under Milestone J. Gates 6, 8, and 10 stay failed.

The product is usable for a signed-in person reviewing stored jobs and their own applications. Unattended updates wait until the default branch runs these workflows. Email delivery and a production deployment of this branch are not done.

## Milestone I

Checked on 2026-12-27. No catalog rows were inserted. The score stays 34 / 40 = 85%. Beta stays 6 / 10 = 60%. Production stays NO-GO. Draft PR #1 was not merged.

A read-only count on `dnowwxovvgnqvtjlldmm` returned the same catalog as the 2026-12-27 recount above: 15,105 stored jobs, 9,448 confirmed open within 7 days, 736 confirmed open with `country = 'India'`, 113 hiring organizations, 4 enabled startup sources, 13 enabled university or research-institute sources, and 0 email events. Confirmed-open internship or research internship rows with a named country other than India: 52. Confirmed-open research internships: 6. The internships page can also list visiting programmes and fellowships that are not confirmed open. That wider stored set is 139 rows and is not the confirmed-open count.

Startup organizations remain Linear, Notion, Ramp, Razorpay, and Vercel. Razorpay has no verified opening count and no enabled source. Vercel has 0 verified openings. CRED, Groww, and Swiggy are not stored as startups and are not listed on the new directory.

What shipped in the app, without a new migration:

- Match explanations on the overview and on a job. The percent uses the existing weights. Graduation year and a funding preference are shown as notes and are not scored. A stated eligibility conflict still hides the percent. The text says the percent is not a chance of being hired.
- `/dashboard/internships` groups stored named-country listings into open, upcoming, closed, and uncertain. Open requires a verified source and availability open or closing soon. An unverified programme stays uncertain. India eligibility is shown only when the row states it.
- `/dashboard/startups` lists organizations stored as startups. Hiring now still requires `verified_active_openings` greater than 0. A careers page is not treated as hiring. Fresher, internship, and remote figures use at most 1,000 job rows.
- `/dashboard/copilot` answers from stored resume, job, and application fields. A configured Gemini or Groq key may rephrase those notes after consent. A rewrite that adds eligibility or a selection guarantee is discarded. The local answer remains. The route does not mark an application applied.
- Application tracking shows interview conversion only after a row has reached applied, plus follow-up text, a closure note, and the existing status history. A manual add is refused when the same company and role are already tracked. Applied still requires an explicit confirmation or a unique high-confidence email match.
- Resume studio keeps up to six extracted copies in the profile, accepts PDF and DOCX, and does not store the original file. A downloaded text resume keeps the stored summary, skills, experience, and education. A suggested bullet is included only when its previous text is already on the resume.
- The sidebar adds Internships, Startups, and Copilot. The overview shows seven UTC days of status events, saved and outcome counts, and the overlap between profile skills and resume skills. No earlier skill snapshot is stored, so no trend is shown. Job alerts stay in the app. Email digests are not sent.

Local checks after those changes: `npm test` 86 pass, `python -m unittest ingest.test_rules ingest.test_batch_verify` 60 pass, `npm run lint` pass, `npm run typecheck` pass, `npm run build` pass on Next.js 16.5.0, Playwright 6 pass. The browser suite does not open the three new pages. Playwright sets the Gemini and Groq keys empty, so the optional rephrase path was not called.

Still unmet at the end of Milestone I: criterion 36, India confirmed open at 1,000, 50 confirmed-open research internships, hosted onboarding and reminder writes, schedules on the default branch, a stored recruitment message plus email reminder delivery, and a production deployment of this branch. Milestone J records the hosted writes below. The other items stay unmet.

## Milestone J

Checked on 2026-12-27. Current score is 36 / 40 = 90%. Beta is 7 / 10 = 70%. Production is NO-GO. Draft PR #1 was not merged and production was not promoted.

Criteria 29 and 30 pass. A new hosted auth user, `growtrack-j-1798381446276@example.invalid` (`369a162e-68f3-4214-aa30-54707f2e45df`), saved onboarding, one resume version, an unrelated JSON field, and a reminder. The same user then edited the reminder title, marked it done, and deleted it. Each read used a fresh password sign-in. Writes used that user's access token against row security. The service role was used only to create the auth user. No personal profile was read or updated. The hosted browser form was not clicked. The Next.js actions call `withPreservedProfileFields`, and the unit test checks that a profile save keeps `catalogNote`, resume versions, and reminders.

The same read-only count before and after this milestone:

| Fact | Count |
| --- | --- |
| Stored jobs | 15105 |
| Confirmed open within 7 days | 9448 |
| Confirmed open with country India | 736 |
| India rows never health-checked | 238 |
| Confirmed-open research internships | 6 |
| Hiring organizations | 113 |
| Enabled startup sources | 4 |
| Enabled research or university sources | 13 |
| Email events | 0 |
| Verified-open rows first stored in 24 hours | 2 |
| Of those, country India | 1 |

736 plus 238 unchecked India rows is 974, which is still under 1,000 even if every unchecked India row later confirms open. The 24-hour figures are not the catalog total. The overview hides that sentence when the count query fails.

Research registration (`discover_organizations.py --research-only`) added no sources. Phrase checks that stayed unregistered: `daad-rise` HTTP 302, `utokyo-utrip` URL error, `iitk-surge` HTTP 301, `kaust-vsrp` HTTP 200 without the required phrases. Pages that already contained the required phrases were already registered. Candidate board registration added 0 sources. Greenhouse tokens that returned 404 were not enabled, including meesho, cred, phonepe, zepto, swiggy, zomato, bharatpe, sharechat, chargebee, clevertap, whatfix, darwinbox, smallcase, nykaa, rapido, urbancompany, and flipkart. `greenhouse:purestorage` returned HTTP 200 as Everpure and was refused. SmartRecruiters tokens Bosch, Siemens, ABB, Vodafone, Deloitte, Visa, insightsoftware, SopraSteria, and Sandisk returned HTTP 200 without a company name and were refused. No employer was relabeled as a startup. Razorpay, Postman, BrowserStack, Freshworks, Atlassian, and Lever Netflix stay disabled.

The internships directory loads 40 rows per page and filters by title, verified-open or closed, and sort. Upcoming and uncertain rows stay under all stored. The startups directory was not given a new page size. Its fresher and internship figures still read at most 1,000 job rows. Copilot still answers locally when Gemini and Groq keys are empty. External rephrasing still requires the consent checkbox. Playwright covers `/dashboard/internships`, `/dashboard/startups`, `/dashboard/copilot`, resume download, and the eligibility-conflict sentence at 390, 768, and 1440 in light and dark.

Verification was not rewritten. Unchecked and stale rows are still selected first. HTTP 200 alone does not confirm a vacancy. HTTP 429 and 5xx stay uncertain and do not disable a source. An incomplete board list does not mass-close missing ids. The catalog is 15,105 jobs. `verify_opportunities.yml` asks for 2,000 jobs every 12 hours, so a full sweep is about eight runs. Those schedules are on this branch only. GitHub runs scheduled workflows from the default branch, so criterion 37 stays blocked. A free-tier Actions minute budget for a 2,000-job run has not been observed.

Email stays as it was. Apps Script and its trigger were not reinstalled. Synthetic recruiting mail is covered by unit tests and the fixture import, which saves a message for review and does not change application status. Ambiguous company or role matches do not write a status. `email_events` is still 0, so no hosted recruitment message was stored. Reminder email uses Resend only when `RESEND_API_KEY` matches the expected free-tier shape and `REMINDER_FROM_EMAIL` is an address. Neither is set, so delivery stays in the app. Duplicate open reminders are rejected before a send. No live email was sent.

### Deploy and rollback

Do not deploy this branch until criteria 36, 37, 38, and 40 have evidence.

- Leave production at `https://grow-track-go.vercel.app` on `main` `b1efc789dc90e87e4218939580ad01d166422ca8`, deployment `dpl_TmvzJf7og7NBVN1zRsvP2MXmMdhB`.
- A later deploy is a reviewed merge of this feature branch into `main`, then a Vercel promotion of that deployment. Do not force-push.
- No migration was added. Do not reapply old migrations. Row security on profiles, applications, email events, analyses, and alerts stays own-row.
- Required server secrets stay `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Do not put the service role in the browser or in Apps Script.
- After merge, the scheduled jobs are board sync every 4 hours, research sync every 6 hours, verification of 2,000 jobs every 12 hours, and Monday discovery. They share one writer lock.
- Rollback is to point production back at `dpl_TmvzJf7og7NBVN1zRsvP2MXmMdhB`. This milestone wrote no job rows. Leave the hosted test user in place unless a later request deletes it. Do not edit personal application rows.

Still unmet: criterion 36, 1,000 confirmed-open India jobs, 50 confirmed-open research internships, schedules on the default branch, a stored recruitment message plus configured email reminder delivery, and a production deployment of this branch.

## Milestone K

Checked on 2026-12-27. Score stays 36 / 40 = 90%. Beta stays 7 / 10 = 70%. Production stays NO-GO. Draft PR #1 was not merged and production was not promoted.

Explore date filters now use `published_at`. “Published today” is the UTC calendar day. “Published in the last 24 hours” is a rolling window. A row with no publication date is left out of those windows. Cards show the publication date, the first stored date, and the last verified date. A recent import or recheck is not labeled as a new publication. Quick filters cover posted today, the last 24 hours, the last 7 days, freshers, hiring startups, remote from India, paid internships, international research, fully funded, and closing soon. The internships page links to the same paid, funded, research, and closing-soon filters and shows publication and first-stored dates.

Workable’s public widget is parsed when an official career page links to it. Tokens are not guessed. A career-page redirect may land on a renamed board. A link inside the page is kept only when the public list is HTTP 200 and the stated name matches after legal-suffix cleanup. Lever and Ashby lists have no name, so a link from the employer’s own page is the evidence. `porter` / `Porter Works` still does not match. Guessed Greenhouse tokens are not retried.

`verify_opportunities.py --country India` checks that country one job at a time, saved applications in that country first, then deadlines inside 14 days, then unchecked or stale rows. The existing retry stays: four attempts, delay starting at 0.5 seconds and doubling, and only 429, 5xx, and timeouts are retried. A 2,000-job run every 12 hours is about 4,000 jobs a day once the workflow is on the default branch. It is not on the default branch. A free-tier runtime for a 2,000-job run has not been observed.

Read-only recount while `fetch_jobs.py --kind boards --due` was still running:

| Fact | Before | During the sync |
| --- | --- | --- |
| Stored jobs | 15105 | 15134 |
| First stored in 24 hours | 4 | 33 |
| Published in 24 hours | 0 | 0 |
| Confirmed open within 7 days | 9448 | 9448 |
| Confirmed open with country India | 736 | 736 |
| Hiring organizations | 113 | 113 |
| Enabled sources | 131 | 131 |
| Enabled startup sources | 4 | 4 |
| Enabled research or university sources | 13 | 13 |
| Confirmed-open research internships | 6 | 6 |

The 29 additional stored rows were already published before the last 24 hours. Boards finished in that partial sync included Greenhouse Lattice, GitLab (11 listings removed after a complete read), Calendly (not modified), and Airtable. The sync had not finished. Official career HTML for Zoho, PhonePe, Meesho, and Flipkart contained no Greenhouse, Lever, Ashby, SmartRecruiters, or Workable link. No startup was relabeled. Adzuna, Remotive, Arbeitnow, Jobicy, JobsInternshipsWale, LinkedIn, and yc-oss were not connected.

Checked again on 2026-12-28. The interrupted board sync had stopped after Greenhouse CircleCI. A later recount before this pass was stored 15,135, first stored in 24 hours 34, published in 24 hours 0, confirmed open 9,450, India 736, startup sources 4, research sources 13, research internships 6, and hiring organizations 113. The only organizations without an enabled source are the blocked boards Atlassian, BrowserStack, Netflix, Postman, and Razorpay.

Career discovery now reads one robots.txt and one sitemap after the career HTML has no ATS link, then at most four same-host career pages. It does not guess a token. Sitemap checks of Zoho, PhonePe, Meesho, Flipkart, Swiggy, Zomato, Groww, Nykaa, Zepto, CRED, Chargebee, and Whatfix found no permitted ATS URL. `--career-url https://host|Name` can register a named official page, at most eight, and still refuses a name mismatch or a blocked board.

The NUS School of Computing Summer Research Internship 2027 page was live on 2026-12-28. It says applications are open and the deadline is 15 January 2027. The page does not state a timezone. The stated scholarship is SGD 500 per week for 10 weeks. Students arrange their own accommodation. Superscript ordinals such as `15<sup>th</sup>` are read as 15th. A mention of PhD students as presenters is not stored as the applicant degree. The official-page fetch records a high-confidence health check only when that page still shows an open window. An `official:` id is not treated as an ATS requisition, so the board verifier does not mark it closed or manually reviewed for a missing board id.

| Fact | Before this pass | After the NUS fetch |
| --- | --- | --- |
| Stored jobs | 15135 | 15136 |
| First stored in 24 hours | 34 | 35 |
| Published in 24 hours | 0 | 0 |
| Confirmed open within 7 days | 9450 | 9451 |
| Confirmed open with country India | 736 | 736 |
| Hiring organizations | 113 | 113 |
| Enabled sources | 131 | 132 |
| Enabled startup sources | 4 | 4 |
| Enabled research or university sources | 13 | 14 |
| Confirmed-open research internships | 6 | 7 |

The new row is `official:nus-soc-sri:2027`. `published_at` is null, so it is newly stored and not newly published. Source: https://www.comp.nus.edu.sg/programmes/pg/events/res-internship/. KAUST, DAAD RISE, University of Tokyo UTRIP, and IIT Kanpur SURGE were checked again and not registered. Score stays 36 / 40. Beta stays 7 / 10. Production stays NO-GO.

On 2026-12-28 a complete read of twelve already-enabled India-producing boards (Greenhouse Databricks, Zenoti, Stripe, Okta, Fivetran, Payoneer, Celonis, Rubrik, and Zscaler; SmartRecruiters Freshworks, Swiggy, and Sutherland) stored 108 new rows and marked 182 listings removed because they were absent from those complete lists. Nothing was deleted. A follow-up verification of rows first stored in the last three hours checked 108 jobs on the same 12 boards in 144 seconds. All 108 were open. That is about 45 checked jobs a minute when each board list is fetched once. The scheduled 2,000-job run every 12 hours is still about 4,000 jobs a day, and it still does not run until this branch is the default branch.

Ten of the newly stored rows have a source publication time in the last 24 hours: Swiggy Deputy City Head and Cluster Manager, both country India and published on 2026-12-28, plus eight Celonis rows in Germany across four repeated titles. The other new rows were published earlier and were only first stored today. Eighteen of the new rows are confirmed-open country India. Confirmed-open India fell from 736 to 724 because the complete reads removed more previously confirmed India listings than the 18 new ones replaced. Hiring organizations were not refreshed.

| Fact | After the NUS fetch | After this board read and verification |
| --- | --- | --- |
| Stored jobs | 15136 | 15244 |
| First stored in 24 hours | 35 | 143 |
| Published in 24 hours | 0 | 10 |
| Confirmed open within 7 days | 9451 | 9408 |
| Confirmed open with country India | 736 | 724 |
| Hiring organizations | 113 | 113 |
| Enabled sources | 132 | 132 |
| Enabled startup sources | 4 | 4 |
| Enabled research or university sources | 14 | 14 |
| Confirmed-open research internships | 7 | 7 |

## Milestone L

Checked on 2026-12-28. No new database migration. The twelve-board removals were not restored. Each of those source runs finished `complete=true`: Databricks listed 715 removed 34, Zenoti 56/5, Stripe 722/26, Okta 312/34, Fivetran 170/5, Payoneer 106/7, Celonis 254/3, Rubrik 234/18, Zscaler 315/31, SmartRecruiters Freshworks 116/0, Swiggy 120/19, Sutherland 480/0. Those 182 absences came from complete public lists. A later complete list that shrinks by more than half and by more than 50 ids, against a previous listed count of at least 80, is recorded and does not remove listings.

Remotive, Jobicy, and Arbeitnow were checked again and not stored. Remotive forbids submitting its jobs to third-party sites and returns a remotive.com URL. Jobicy's public `url` is a Jobicy listing; a direct ATS URL needs a paid key. Arbeitnow returns arbeitnow.com URLs and no terms page permitting employer copies. Adzuna was not called: no API key is configured. startup.jobs, LinkedIn, Naukri, and yc-oss stay refused. Ashby, Lever, Greenhouse, SmartRecruiters, and the Workable widget remain the permitted board adapters. Ashby rows with `isListed: false` are not stored. An employer Schema.org JobPosting is parsed only from that employer's page or a same-host feed, and a second hiring organization on the same page is not registered.

Career HTML for PromptQL (Hasura's careers redirect), Juspay, Anthropic, and OpenAI contained no Greenhouse, Lever, Ashby, SmartRecruiters, or Workable URL. No token was guessed. EMBL's 2027 winter PhD round is closed. EMBL undergraduate internships are a contact-the-group instruction, not a dated opening. IISER Pune's openings list shows closed staff advertisements.

HKUST Summer UG Research Program 2027 is live. Nomination runs through 5 Feb 2027 and the stated deadline is 15 Feb 2027. The page names undergraduate students and does not state a stipend, full funding, travel, accommodation, duration, or India-specific eligibility. Those fields stay unknown. Country on the page is Hong Kong. Row `official:hkust-ug-research:2027` is a confirmed-open research internship.

| Fact | After Milestone K | After this pass |
| --- | --- | --- |
| Stored jobs | 15244 | 15245 |
| First stored in 24 hours | 143 | 144 |
| Published in 24 hours | 10 | 10 |
| Confirmed open within 7 days | 9408 | 9409 |
| Confirmed open with country India | 724 | 724 |
| India-eligible remote, confirmed open | not separately counted | 18 |
| Closed listings | not in that table | 4 |
| Expired listings | not in that table | 1779 |
| Removed listings | 182 from that read | 923 stored as removed |
| Hiring organizations | 113 | 113 |
| Enabled sources | 132 | 133 |
| Enabled startup sources | 4 | 4 |
| Enabled research or university sources | 14 | 15 |
| Confirmed-open research internships | 7 | 8 |

Criteria 36, 37, 38, and 40 stay unmet. Score stays 36 / 40. Beta stays 7 / 10. Production stays NO-GO. Resend is not configured. The mocked reminder test does not send mail.

A later check the same day registered one more official programme. JNCASR Summer Research Fellowship Programme 2027 is open on https://srfp.aitchnu.tech/landing, the portal linked from the JNCASR announcement. Deadline 15 January 2027. The page states a fellowship of Rs. 12,500 per month, travel support, a 2-month placement, and undergraduate or postgraduate study. It does not state accommodation or an India-nationality rule. Country is India because the address names Bengaluru, Karnataka, India. Row `official:jncasr-srfp:2027` is a confirmed-open research internship. `eligibility_for_india` stays unknown.

These calls were not registered. IAS, INSA, and NASI SRFP 2027 and FAST-SF 2027 closed on 30 November 2026. NCRA-TIFR VSRP 2027 is not open yet; the page says applications open in mid-January. TIFR Graduate School 2027 closed on 25 October 2026. Max Planck Biological Physics closed on 29 November 2026. MPIIB-ISI closed on 27 November 2026. The MPIWG summer academy closed on 1 November 2026. ISTA's ISTernship is paused for 2026 and 2027, and its year-round internships say to contact a group leader. NTU Global Connect opens 15 January 2027. A*STAR attachment pages had no dated open student deadline. Career pages for CleverTap, Darwinbox, Innovaccer, Zeta, ACKO, NoBroker, Delhivery, MoEngage, Cashfree, Shiprocket, Practo, PharmEasy, LeadSquared, Yellow.ai, and Gupshup had no public Greenhouse, Lever, Ashby, SmartRecruiters, or Workable link. Observe.AI linked a Greenhouse embed that returned HTTP 404. No token was guessed.

Recount after that registration, with no board refresh: stored 15246, discovered in 24 hours 145, published in 24 hours 10, confirmed open within 7 days 9363, India 721, India-eligible remote 18, closed 4, expired 1779, removed 923, enabled 134, startup sources 4, research sources 16, confirmed-open research internships 9, hiring organizations 113, email_events 0. Confirmed-open is lower than the earlier same-day count because some health checks are now older than seven days. No listing was closed in this pass. Score stays 36 / 40. Beta stays 7 / 10. Production stays NO-GO.

Startup sources stay 4 of 50. Research sources are 16 of 30. Confirmed-open research internships are 9 of 50. India confirmed-open roles are 721 of 1,000. Hiring organizations stay 113 of 150. Score stays 36 / 40. Beta stays 7 / 10. Production stays NO-GO.

### Deploy and rollback

The Milestone J checklist still applies.

- GitHub schedules run only from the default branch. This branch already has `workflow_dispatch` and cron for discovery, board sync, research sync, and verification. Do not merge to turn the cron on.
- Leave Vercel production on `main` `b1efc789dc90e87e4218939580ad01d166422ca8`, deployment `dpl_TmvzJf7og7NBVN1zRsvP2MXmMdhB`.
- Supabase ref `dnowwxovvgnqvtjlldmm`. No migration was added. Do not reapply old migrations.
- Apps Script was not reinstalled and personal mail was not read. Paste `Code.gs` only if the bypass read order is wanted, and do not run `install()`.
- Resend stays off. `email_events` was 0. No reminder email was sent.
- Rollback remains the production deployment above. Do not delete the hosted test user from Milestone J.

## Milestone M

Checked on 2026-12-28. No new database migration. No production merge.

Source discovery now keeps a local candidate registry. Workday, Zoho Recruit, and BambooHR stay rejected. Recruitee, Personio, and Teamtailor have parsers only, with no employer token and no live fetch. Known failures are not probed again before the stored retry date. `python scripts/orchestrate.py --dry-run` runs discovery and skips ingestion and verification. A real orchestrate run is not the feature-branch path, because its research ingestion writes the shared database. GitHub `workflow_dispatch` on this branch can also write that database. Leave those workflows undispatched until a merge is approved.

NTU Global Connect Fellowship 2027 is stored as upcoming, not open. The page states an application period of 15 Jan–15 Feb 2027, Singapore, bachelor's or master's students, and accommodation. It does not say fully funded, and no stipend amount is stored. Row `official:ntu-global-connect:2027`. NCRA-TIFR Visiting Students' Research Programme is stored as upcoming. The page says applications open in mid-January and does not give the day. City Pune and country India come from the address line. The next check date 2027-01-15 is a schedule, not an opening date. Row `official:ncra-vsrp:undated`. Neither row is a confirmed-open research internship.

One freshness batch checked 80 stored rows across 11 boards in 118 seconds: 78 still open, 2 requires_manual, 0 closed. Timeouts and incomplete lists were not treated as closures. Expired verification went from 47 rows to 0. Expired and removed listings did not change.

| Fact | Before this pass | After this pass |
| --- | --- | --- |
| Stored jobs | 15246 | 15248 |
| First stored in 24 hours | 145 | 147 |
| Published in 24 hours | 10 | 10 |
| Confirmed open within 7 days | 9363 | 9413 |
| Confirmed open with country India | 721 | 725 |
| India-eligible remote, confirmed open | 18 | 18 |
| Upcoming programmes | 0 | 2 |
| Verified rows with a check older than 7 days | 47 | 0 |
| Closed listings | 4 | 4 |
| Expired listings | 1779 | 1779 |
| Removed listings | 923 | 923 |
| Hiring organizations | 113 | 113 |
| Enabled sources | 134 | 136 |
| Enabled startup sources | 4 | 4 |
| Enabled official pages | 15 | 17 |
| Research sources, official pages plus CERN | 16 | 18 |
| Confirmed-open research internships | 9 | 9 |
| email_events | 0 | 0 |

Criteria 36, 37, 38, and 40 stay unmet. Score stays 36 / 40. Beta stays 7 / 10. Production stays NO-GO. Resend is not configured. The mocked reminder test does not send mail.

Merging PR #1 would put the four writer workflows on the default branch, so their crons would start and write the shared Supabase project. If Vercel production tracks `main`, that merge would also replace https://grow-track-go.vercel.app. Rollback remains deployment `dpl_TmvzJf7og7NBVN1zRsvP2MXmMdhB`. Do not merge to turn schedules on.

## Milestone N

Checked on 2026-12-28. No migration. No production deploy. Repository variables were not set and no writer workflow was dispatched.

`scripts/orchestrate.py` defaults to `--plan` and does not run commands. `--dry-run` is the only non-apply mode that executes, and writer commands keep `--dry-run`. `--apply` is required before a command omits that flag. Dedup without row bodies is `skipped`. Metrics fail when the stored count is missing. A failed stage is not stored as complete. A live lock exits 2. A dead lock is replaced.

The four writer workflows call `scripts/writer_gate.py` first. A missing switch, a non-default branch, or any event other than `schedule` or `workflow_dispatch` exits 3 before the writer starts. CI still runs `grow-track-checks.yml` only. Merging can start the crons, and those crons still refuse to write until `GROW_TRACK_WRITERS_ENABLED` and the matching stage switch are set on the default branch. Production stays NO-GO because a merge to `main` can still replace the Vercel production deployment.

Reminder rows in `queued`, `claimed`, and retryable `failed` are no longer cut at 40. Delivery is claimed in the profile snapshot before a mocked send. Resend stays off. There is no separate clock; due retries run on the next reminder save. `scripts/release_preflight.py` reports presence and `production_go: false` without printing secret values.

Score stays 36/40. Beta stays 7/10. Criteria 36, 37, 38, and 40 stay unmet.

## Milestone O

Checked on 2026-12-30. No migration. No production deploy. Writer switches were not set and no writer workflow was dispatched.

Dry-run `b7c8e6ce79de4660ab8333bf8be29acd` resumed after discovery. Discovery had considered 15 candidates, with 0 due and 15 held. Board ingestion attempted 118 sources and failed 0. Research ingestion attempted 18 and failed 0. Both commands printed `dry-run finished; no database writes`. The run normalized 14,134 rows (India 922, country unknown 4,934; greenhouse 11,838, SmartRecruiters 1,583, Ashby 381, Lever 315, official pages 17). Dedup kept 14,134 and rejected 0. Verification checked 80 links: 71 open, 9 requires_manual, 0 skipped. Metrics read stored 15,248, upcoming 2, writes 0. Failures 0. These rows were reads, not inserts.

The reminder route and `scripts/reminder_schedule.py` stay off unless `GROW_TRACK_REMINDER_WORKER_ENABLED` is true. Even then this milestone does not read hosted profiles or send mail. Expired claims can be retried inside one profile snapshot. A live claim is not delivered again. Profile saves remain last-write-wins.

Hosted `relrowsecurity` is true on the 18 public tables. That is not a live policy test. The auth callback, proof-user rows, decrypted Vercel values, and a production deploy of this branch were not verified. Production is still `dpl_TmvzJf7og7NBVN1zRsvP2MXmMdhB` on main. `production_go` stays false. Score stays 36/40. Beta stays 7/10.

## Milestone P

Checked on 2026-12-30. The full 4096-second ingestion was not repeated. No hosted migration was applied. No writer switch was set. No workflow was dispatched. No email was sent.

The reminder route stays off unless `GROW_TRACK_REMINDER_WORKER_ENABLED` is `true`. An enabled call without the worker secret returns 401. An enabled call with no connected queue returns 503 `queue_unavailable` and does not send mail. Fixture processing covers atomic claims, expired-claim recovery, idempotent delivery, 15-minute then 1-hour backoff, timezone readiness, cancellation, title edits, unsubscribe, a batch cap, and recipient ownership. `scripts/reminder_schedule.py` posts only when armed on `main` with both an https app URL and a secret of at least 16 characters. `supabase/migrations/20261230120000_reminder_deliveries.sql` is additive and unapplied. Profile JSON saves remain last-write-wins.

Location classification uses employer city, state, country, and country-code evidence. Bengaluru and Karnataka map to India. Indianapolis, Indiana, Punjab, and a bare Remote stay unresolved. Bengaluru or London stays multi-country. Worldwide remote is not India-eligible. Dedup rejects a repeated id, a shared canonical URL after `utm` and `gh_src` stripping, and an empty id, and it keeps a repost with a new id and URL. The earlier zero-reject count matches an already unique combined set.

Board fetches use up to 4 workers (cap 6) and a per-host pacer instead of an extra sleep after every source. A local 4-by-50ms batch measured 0.202s serial and 0.055s parallel. Four public board reads measured 5.978s serial and 4.073s parallel; the Stripe Greenhouse list returned HTTP 200 in 1.218s. Same-host starts stay 30 per minute. That sample was not a full crawl.

Hosted RLS was not exercised with user JWTs because that would write the shared database. A fixture predicate rejects anon and the other user for profiles, resume versions, applications, status events, reminders, email events, and saved opportunities. `release_preflight.py` reports 14 migration files, no missing RLS statements, gated writer workflows, `production_go` false, and the writer switches off. Score stays 36/40. Beta stays 7/10.

## Milestone Q

Checked on 2026-12-30. Hosted `schema_migrations` did not contain `20261230120000`, so that unapplied file was corrected in place and was not applied to the shared project. Claims require both `due_at <= now()` and a due retry time, a unique `claim_token`, and a settle that matches the live token. Authenticated users can select their own rows and cannot insert, update, or delete deliveries or history. The worker route opens a service-role queue only when the reminder switch is on and reports that queue name. A missing queue returns 503 and does not send. Profile JSON is saved before the queue mirror, and the mirror does not accept a client recipient. The SQL integration suite runs on disposable Postgres in `grow-track-checks`. This laptop has no PostgreSQL server, so that suite was not executed here. Score stays 36/40. Beta stays 7/10. Production stays NO-GO.

## Milestone R

Checked on 2026-12-31. Profile reminder saves no longer treat a failed or missing delivery queue as a scheduled email. Email consent is stored in `reminder_email_preferences` and is required before a claim can be marked sent. Editing a reminder cancels and enqueues in one `replace_reminder_delivery` call. The hosted migration `20261230120000` stays unapplied. Score stays 36/40. Beta stays 7/10. Production stays NO-GO.
