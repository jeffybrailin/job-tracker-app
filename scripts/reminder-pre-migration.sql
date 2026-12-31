-- Read-only. Safe before the reminder migration is applied.
select version
from supabase_migrations.schema_migrations
where version = '20261230120000';

select to_regclass('public.reminder_deliveries') as reminder_deliveries,
       to_regclass('public.reminder_delivery_events') as reminder_delivery_events,
       to_regclass('public.reminder_email_preferences') as reminder_email_preferences,
       to_regclass('auth.users') as auth_users,
       to_regclass('public.profiles') as profiles;
