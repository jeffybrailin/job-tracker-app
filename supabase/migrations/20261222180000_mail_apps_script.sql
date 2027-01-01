-- Optional Apps Script mail sync. The service role stays on the server.
-- Authenticated users can manage their own integration row, but cannot read the sealed secret.
-- Replay receipts are server-only.

alter table public.email_events
  add column external_message_id text;

alter table public.email_events
  add constraint email_events_external_message_id_check
  check (
    external_message_id is null
    or external_message_id ~ '^[A-Za-z0-9_-]{8,64}$'
  );

create unique index email_events_user_external_message_uidx
  on public.email_events (user_id, external_message_id)
  where external_message_id is not null;

create table public.mail_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default 'GrowTrack',
  secret_ciphertext text not null,
  status text not null default 'active',
  last_success_at timestamptz,
  last_test_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint mail_integrations_label_check check (char_length(label) between 1 and 40),
  constraint mail_integrations_secret_check check (char_length(secret_ciphertext) between 16 and 2000),
  constraint mail_integrations_status_check check (status in ('active', 'paused', 'revoked'))
);

create index mail_integrations_user_idx
  on public.mail_integrations (user_id);

create unique index mail_integrations_one_live_uidx
  on public.mail_integrations (user_id)
  where status in ('active', 'paused');

create table public.mail_ingest_receipts (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null references public.mail_integrations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  nonce text not null,
  created_at timestamptz not null default now(),
  constraint mail_ingest_receipts_nonce_check check (nonce ~ '^[A-Za-z0-9_-]{16,128}$'),
  constraint mail_ingest_receipts_nonce_key unique (integration_id, nonce)
);

create index mail_ingest_receipts_integration_created_idx
  on public.mail_ingest_receipts (integration_id, created_at desc);

alter table public.mail_integrations enable row level security;
alter table public.mail_ingest_receipts enable row level security;

revoke all on table public.mail_integrations from public, anon, authenticated;
grant select, insert, update on table public.mail_integrations to authenticated;
grant select, insert, update, delete on table public.mail_integrations to service_role;
revoke select (secret_ciphertext) on table public.mail_integrations from authenticated;

revoke all on table public.mail_ingest_receipts from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_ingest_receipts to service_role;

create policy mail_integrations_select_own
  on public.mail_integrations
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy mail_integrations_insert_own
  on public.mail_integrations
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy mail_integrations_update_own
  on public.mail_integrations
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
