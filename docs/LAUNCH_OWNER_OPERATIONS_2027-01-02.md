# Grow Track launch owner operations — 2 January 2027

**Not a public-launch approval.** Production is deployed for the existing users;
new identity sign-in, transactional email, a verified backup/restore, hosting
eligibility and public Gmail approval remain separate gates.

## Confirmed state

- Production PR #19 corrects recruitment mail received-date ordering. The hosted
  dashboard showed IBM and Capgemini receipts. It did not invent application
  stages or mark any application submitted.
- Both 20261230120000 and 20270101220000 were present in hosted migration history.
  All 21 public tables had RLS enabled. Supabase's Security Advisor showed zero
  errors and three warnings; two concerned the platform's event-trigger function.
- The proposed 20270102133000 migration only revokes direct EXECUTE from
  PUBLIC, anon and authenticated on the existing function. The enabled
  ensure_rls event trigger remains installed. Do not run it until reviewed
  and approved. The test suite verifies that auto-RLS still fires in a
  disposable Postgres fixture. The third warning (leaked-password protection)
  [requires Pro](https://supabase.com/docs/guides/auth/password-security); keep
  the existing passwordless sign-in and do not enable billing.
- Google provider is disabled; GitHub and email are enabled. The PR #18
  preview branch flag and exact callback allowlist are set. Create an
  identity-only Google OAuth client with openid/email/profile, add the Supabase
  OAuth callback, then enter the credentials directly in Supabase's provider
  form. Do not use the separate restricted-scope Gmail client.
- Leave email login visible until existing email-only users have a working
  alternative. Supabase custom SMTP is off. The default sender is not a
  general-purpose public signup solution. Configure a verified transactional
  SMTP sender only when approved; it is separate from Gmail inbox access.

## Database backup on a free plan (owner's Windows laptop, no Docker)

Supabase Free does not provide scheduled project backups. Follow the official
[backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
for a supported portable Supabase migration. The Supabase CLI dump normally
uses Docker. For a no-Docker **app-data archival checkpoint**, use the native
Postgres client on an encrypted private drive below. Unlike Supabase's CLI,
raw pg_dump is not a complete supported Supabase service migration.

1. Install PostgreSQL client tools matching or newer than the hosted server.
   In Supabase → Connect, select the direct connection (if IPv6 works) or the
   **session pooler** (not transaction pooler). Verify the project ref is
   dnowwxovvgnqvtjlldmm, and database is postgres. Never reset a DB password
   merely to run a backup.
2. In PowerShell, use the actual host, port and user shown in Connect.
   Enter the database password at pg_dump's prompt; do not paste it in chat,
   a command argument, shell history or GitHub. Keep the directory outside
   the repository, out of synced/shared folders and on an encrypted volume.

```powershell
$dir = Join-Path $HOME ("GrowTrack-Private-Backups\\$(Get-Date -Format yyyyMMdd-HHmmss)")
New-Item -ItemType Directory -Path $dir | Out-Null
$backup = Join-Path $dir 'grow-track.dump'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = '<PATH_TO_SUPABASE_CA_CERTIFICATE>'
pg_dump -h '<DIRECT_OR_SESSION_POOLER_HOST>' -p '<PORT>' -U '<USER_FROM_CONNECT>' -d postgres -W --format=custom --schema=public --schema=auth --schema=supabase_migrations --file=$backup
if ($LASTEXITCODE -ne 0) { throw "Backup failed; do not treat the file as a backup." }
pg_restore --list $backup | Out-File (Join-Path $dir 'archive-inventory.txt')
if ($LASTEXITCODE -ne 0) { throw "Archive inspection failed." }
Get-FileHash -Algorithm SHA256 $backup
Remove-Item Env:PGSSLMODE
Remove-Item Env:PGSSLROOTCERT
```

The archive contains personal data (including private inbox/history records,
auth and integration metadata) and must be treated as sensitive. Never upload
it to GitHub or send it through chat. Keep separate private/off-site encrypted
copies. Inventory/hash only prove an archive can be listed, not that a restore
works. Raw pg_dump does not back up all managed settings, Vault, external
storage blobs, OAuth or SMTP configuration, API keys, or provider credentials.

3. For a supported full recovery, use Supabase's documented backup/restore
procedure, with an isolated disposable destination and reviewed grants. Do not
run pg_restore into the production project or use the archive as an unreviewed
migration script. Re-test RLS, auth callbacks, email/AI opt-in, queue idempotency,
storage objects and account deletion in the recovery environment. Record
successful restore date, row-count comparison and isolation checks. Until
then the full backup/restore launch gate is incomplete.

## Safe integration test execution

`npm run test:reminder-db` is destructive **only on a disposable fixture**.
It now requires DATABASE_URL to point to a local reminder_queue DB and
GROW_TRACK_DISPOSABLE_DB=true; production URL must never be used. A restart
requires the explicit fixture container ID (CI supplies its Postgres service
ID). Local Postgres need not use Docker when restart is disabled. CI also
replays a native pg_dump/pg_restore archive of synthetic auth/public/migration
fixture data into a new disposable database, compares table counts, RLS and
policies, and verifies two-account isolation and secret ACLs. It is **not**
a backup or restore of the hosted project; that remains the owner's gate.

## Final release checklist

- [ ] New non-team user Google signup and existing login both tested on preview.
- [ ] PR #18 reviewed on current main; run CI before production merge.
- [ ] Actual configured Gemini/Groq smoke tests on fictional data with consent.
- [ ] Review and apply only the approved RLS-trigger migration, re-run advisors.
- [ ] Private backup and isolated restore verified; no production resets.
- [ ] Verified SMTP and outbound reminder provider or keep email delivery off.
- [ ] Public Gmail OAuth verification/assessment where required; existing
  consented Apps Script path remains private/user-owned.
- [ ] Confirm hosting plan is permitted for launch use and quotas/monitoring;
  Vercel Hobby is personal/non-commercial.
- [ ] Deploy reviewed commit, verify public/owner pages and rollback candidate.
