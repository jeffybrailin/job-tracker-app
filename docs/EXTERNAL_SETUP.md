# External setup

Grow Track runs locally without these optional credentials. Do not commit values. Do not print them in logs or pull requests.

## Already required for the signed-in app

Copy `.env.example` to `.env.local`.

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Supabase Auth redirect allow list:

- `http://localhost:3000/auth/callback`

GitHub sign-in is configured in the Supabase dashboard, not with a Google client.

## Server-only ingestion and the mail webhook

- `SUPABASE_SERVICE_ROLE_KEY`

GitHub Actions secrets with the same names, already present on the repository: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. The service role stays out of client components.

Scheduled ingestion and verification run only from the default branch. This feature branch is not the default branch. Merging pull request #1 is the remaining approval that turns on `.github/workflows/sync_jobs.yml`, `sync_research.yml`, and `verify_opportunities.yml`.

## Gmail inbox connection — not configured

The product does not show a connected Gmail account. These names are absent from the repository secrets:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

When they are created, the OAuth client needs the redirect `http://localhost:3000/auth/callback` for local use, plus the production callback only after a host exists. Gmail inbox access is separate from outbound email. No transactional email provider is configured, so reminders stay in the app.

Check the unsigned claim:

```powershell
npm run dev -- -p 3000
```

Open Settings. The connected-accounts section must say Gmail is not connected.

## Optional model keys

`GEMINI_API_KEY` and `GROQ_API_KEY` are optional. PDF extraction and ATS matching run without them. `GITHUB_TOKEN` is optional for the GitHub connector.

## Commands that do not need Gmail

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

From `scripts`:

```powershell
python -m unittest ingest.test_rules
python scripts/fetch_jobs.py --kind boards
python scripts/verify_opportunities.py --limit 100 --spread
```
