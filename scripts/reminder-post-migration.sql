-- Read-only catalog check. Run only after the owner applies
-- supabase/migrations/20261230120000_reminder_deliveries.sql.
-- Do not run this against the shared database before that approval.
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('reminder_deliveries', 'reminder_delivery_events', 'reminder_email_preferences')
order by c.relname;

select p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'claim_reminder_deliveries',
    'settle_reminder_delivery',
    'replace_reminder_delivery',
    'set_reminder_email_preference',
    'reminder_email_consent'
  )
order by p.proname;

select indexname
from pg_indexes
where schemaname = 'public'
  and indexname in ('reminder_deliveries_due_idx', 'reminder_deliveries_claim_token_idx')
order by indexname;

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'reminder_deliveries'
  and grantee = 'authenticated'
order by privilege_type;
