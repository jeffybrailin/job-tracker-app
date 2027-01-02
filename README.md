# Grow Track

Grow Track is a local Next.js app for tracking applications and browsing stored opportunities. The signed-in Explore page reads `public.jobs` on the hosted Supabase project. It includes permitted employer boards and a small set of checked research programs.

India is the default location for jobs. Research, fellowships, scholarships, summer programs, funding filters, visiting programs, and university research show every stored country until you pick a location. A missing deadline is not treated as an open call. A stipend is not labeled fully funded unless the official page says fully funded.

## Run it locally

```powershell
npm ci
npm run dev -- -p 3000
```

Open http://localhost:3000. The auth callback is http://localhost:3000/auth/callback. Copy `.env.example` to `.env.local` and set your Supabase project URL and public anon or publishable key before building. Apply the checked-in Supabase migrations, allow the app’s `/auth/callback` URL in Supabase, then configure GitHub OAuth or email sign-in there. Ingestion scripts and the optional webhook also need a server-only service-role key; never expose it as a public variable or commit it. `GET /api/ready` checks whether the app has public Supabase configuration; it does not verify credentials or the catalog.

Research and board syncs do not use Docker:

```powershell
python scripts/discover_organizations.py --research-only
python scripts/fetch_jobs.py --kind research
python scripts/fetch_jobs.py --kind boards
python scripts/verify_opportunities.py --limit 500
```

`--research-only` registers a source only after the official page or public board responds and the expected program text is present. `--kind research` updates those sources. `--kind boards` updates permitted employer boards and does not refetch research pages.

## Checks

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
cd scripts
python -m unittest ingest.test_rules
```

Playwright runs the actual Next.js app against a loopback fixture with two synthetic accounts. It needs no external database, real OAuth credentials, or AI keys, and never submits an application. Run the Python tests from the `scripts` directory.

## Scheduled sync

`.github/workflows/sync_jobs.yml` fetches boards every four hours. `.github/workflows/sync_research.yml` fetches research sources every six hours. `.github/workflows/verify_opportunities.yml` checks opportunity links every 12 hours. GitHub runs those schedules only from the default branch. Until this branch is merged, the default branch still runs the previous fetcher, and the health check has not run on GitHub. Do not merge unless you intend to replace that job.

Secrets for the workflows are `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Gmail and optional keys are listed in `docs/EXTERNAL_SETUP.md`. Gmail is not connected.

## What the catalog is not

Explore shows rows that were fetched and stored. It does not search the live web on each page view. LinkedIn and Naukri are not scraped. Pasted recruitment email goes to the signed-in review queue by default. Turn on status updates only if you want a unique, high-confidence match to update the tracked application. An optional Apps Script can send short recruitment updates after you install it. Gmail is not connected until that script completes an authorized mailbox sync. Email reminders are not delivered. PDF resume extraction and ATS matching run without AI keys. External AI assistance is optional and requires explicit opt-in. See `DEVELOPMENT_PROGRESS.md` for the sources that were actually synced and the programs that were left out.

For launch owner checks and private backup/restore guidance, see [launch owner operations](docs/LAUNCH_OWNER_OPERATIONS_2027-01-02.md). Database integration tests require an explicitly disposable local database; never use a production connection.
