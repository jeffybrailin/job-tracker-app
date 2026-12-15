# Grow Track

Grow Track is a local Next.js app for tracking applications and browsing stored opportunities. The signed-in Explore page reads `public.jobs` on the hosted Supabase project. It includes permitted employer boards and a small set of checked research programs.

India is the default location for jobs. Research, fellowships, scholarships, summer programs, funding filters, visiting programs, and university research show every stored country until you pick a location. A missing deadline is not treated as an open call. A stipend is not labeled fully funded unless the official page says fully funded.

## Run it locally

```powershell
npm install
npm run dev -- -p 3000
```

Open http://localhost:3000. The auth callback is http://localhost:3000/auth/callback. Copy `.env.local` from your own Supabase project. The app needs the public Supabase URL and anon key. Ingestion scripts also need `SUPABASE_SERVICE_ROLE_KEY`. Do not commit that file.

Research and board syncs do not use Docker:

```powershell
python scripts/discover_organizations.py --research-only
python scripts/fetch_jobs.py --kind research
python scripts/fetch_jobs.py --kind boards
python scripts/verify_opportunities.py --limit 40
```

`--research-only` registers a source only after the official page or public board responds and the expected program text is present. `--kind research` updates those sources. `--kind boards` updates permitted employer boards and does not refetch research pages.

## Checks

```powershell
npm run lint
npx tsc --noEmit
npm test
npm run build
python -m unittest ingest.test_rules
```

Run the Python tests from the `scripts` directory.

## Scheduled sync

`.github/workflows/sync_jobs.yml` fetches boards every four hours. `.github/workflows/sync_research.yml` fetches research sources every six hours. `.github/workflows/verify_opportunities.yml` checks opportunity links every 12 hours. GitHub runs those schedules only from the default branch. Until this branch is merged, the default branch still runs the previous fetcher, and the health check has not run on GitHub. Do not merge unless you intend to replace that job.

Secrets for the workflows are `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

## What the catalog is not

Explore shows rows that were fetched and stored. It does not search the live web on each page view. LinkedIn and Naukri are not scraped. A pasted announcement stays in the signed-in review queue. Gmail import needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, which are not set. See `DEVELOPMENT_PROGRESS.md` for the sources that were actually synced and the programs that were left out.
