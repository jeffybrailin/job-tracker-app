-- Table SELECT overrides a column-level REVOKE in PostgreSQL. Grant only metadata.
-- Deploy the owner-checked server actions before applying this migration.
begin;
revoke select, insert, update, delete on public.mail_integrations from authenticated;
grant select (id, user_id, label, status, last_success_at, last_test_at, created_at, revoked_at)
  on public.mail_integrations to authenticated;
-- Existing owner RLS SELECT policy remains. All writes now run through verified server actions.
drop policy if exists mail_integrations_insert_own on public.mail_integrations;
drop policy if exists mail_integrations_update_own on public.mail_integrations;
notify pgrst, 'reload schema';
commit;
