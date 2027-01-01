# Grow Track launch readiness — 1 January 2027

This is an evidence-based release handoff, not a claim that all production integrations work. Previous milestone counts in PROJECT_STATUS.md are historical; they are not a new count of today's active jobs.

## Production baseline

- PR #7 `284e9cc5e870a103bb5377497b839f880b6789bd` is merged and deployed at https://grow-track-go.vercel.app. GitHub push CI 53166125437 passed; Vercel deployment succeeded. Public home returned 200. `/api/ready` says Supabase public config is present; direct Gmail availability is false.
- PR #5 remains a separate authenticated test deployment. Gmail read-only authorization, 119-day historical backfill, receipt matching and extracted reminders were exercised with fixtures. Real user consent/provider sync is not verified; direct Gmail does not ship in this release.
- Apps Script installs run independently of browser state. Existing installations must replace Code.gs with the latest version (and preserve their current trigger and credential); existing scripts cannot change themselves from a web deploy.
- Scheduled board sync run 53164377440 was executing its fetch step. Scheduled reminder run 53163271023 completed but explicitly reported "reminder worker disabled; no delivery." A successful skipped scheduler does not count as delivery.
- Historical hosted count on 28 December: 9,413 verified-open within seven days, 725 in India, 113 hiring organizations, 4 startup sources, 18 research sources. Do not represent this as today's live count or as entry-level/India-only coverage.

## Proposed launch-hardening release

- Public privacy and usage pages linked from landing and settings. These are product descriptions; owner must approve the final public contact and legal wording.
- Owner-only bounded JSON export; excludes auth tokens, integration secrets, original attachments and server-only replay/delivery records. Download limit and truncation disclosed. No hosted account data exported during testing.
- Account-deletion code is gated by `GROW_TRACK_ACCOUNT_DELETION_ENABLED=true` plus server configuration. Only POST with same origin and exact confirmation, authenticated account ID and verified fresh login (not token refresh). No real account deleted. Validate hosted cascade, sign-out and revocation on a disposable account before enabling. Disconnect external Google auth and remove Apps Script trigger separately.
- Mail-integration credential privilege hardening fixes the PostgreSQL table-grant-overrides-column-revoke issue. Deploy owner-checked server actions first, then apply only the new `20270101220000_mail_integration_privilege_hardening.sql`. Do not reapply old migrations. Validate with two synthetic users: owner's safe metadata works, another user's rows are hidden, direct secret reads and direct inserts/updates fail; signed sync continues.
- Sync freshness distinguishes an active integration from a successful sync within 45 minutes.
- Official [Academia Sinica TIIP](https://tigpsip.apps.sinica.edu.tw/index.php) application window is 28 Dec 2026–15 Jan 2027 23:59:59 GMT+8 (15 Jan 21:29:59 IST); parser verifies the exact current window. [NSTC IIPP](https://iipp.stpi.niar.org.tw/) states NT$1,000/day for 60–90 days; don't infer its application deadline from internship dates. Sources are registered only by guarded official-page discovery after an accepted live check. They are not counted as stored jobs until ingestion succeeds.

## Owner-controlled release gates

1. Verify fresh real sign-in on a non-team account. GitHub OAuth is supported; email magic links require configured production SMTP for external users. Supabase's built-in email is restricted to team addresses and rate limited: https://supabase.com/docs/guides/auth/auth-smtp. Verify delivery without contacting unrelated people.
2. Verify signed-in production test journey on mobile and desktop, including two separate accounts, email sync, status isolation and account deletion on disposable data. Review earlier hosted RLS and backups with the owner; never reset production.
3. Check read-only current catalog counts, recent successful syncs, vacancy verification and startup/research coverage. Do not conflate global jobs, fresh jobs, open verified jobs and India-eligible entry-level roles. Review actual source-reuse permissions.
4. Apply the additive mail permission migration in the intended Supabase project only after reviewing/authorizing it. Confirm the previously prepared reminder queue migration `20261230120000_reminder_deliveries.sql` status. Apply it only if absent and authorized; validate queue and consent. Configure a verified transactional sender and worker credentials before turning on email delivery. Keep in-app reminders working if email is off.
5. Google Gmail read-only is a restricted scope. Server processing of restricted-scope data can require verification and a security assessment. Keep OAuth private until requirements are met: https://developers.google.com/workspace/gmail/api/auth/scopes. Do not bypass Google verification or expose secrets. The optional user-owned Apps Script route currently avoids a shared app OAuth rollout.
6. Confirm hosting plan is suitable for specific launch use, auth quotas, DB size, GitHub Actions minutes, backups/restore, logging and alerting. Vercel Hobby is for personal non-commercial use: https://vercel.com/pricing. No paid plan or domain without owner approval.
7. Approve privacy-contact channel, deletion workflow, applicable legal notice and source attribution. Prepare rollback to last good Vercel deployment; perform bounded staging tests, not stress tests on the shared production DB.

Launch decision: controlled review/beta is appropriate only for the features tested in the actual environment. Do **not** announce unrestricted/public commercial launch or guaranteed automated mail/email delivery until the gates above are verified.
