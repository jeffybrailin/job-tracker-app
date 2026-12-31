-- Reminder queue. Rewritten before apply: hosted schema_migrations had no 20261230120000 row.
-- Do not apply this file to the shared Supabase project until it is explicitly approved.
-- Authenticated users may read their own rows. Status, claims, recipients, attempts, and history
-- change only through the security-definer functions granted to service_role.

create table public.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null,
  reminder_key text not null,
  recipient text not null,
  title text not null default '',
  due_at timestamptz,
  timezone text not null default 'UTC',
  status text not null default 'queued',
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  claimed_at timestamptz,
  claim_expires timestamptz,
  claim_worker text,
  claim_token uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reminder_deliveries_user_key unique (user_id, idempotency_key),
  constraint reminder_deliveries_status_check check (
    status in ('queued', 'claimed', 'in_app', 'sent', 'failed', 'unsubscribed', 'cancelled')
  ),
  constraint reminder_deliveries_attempts_check check (attempts >= 0 and attempts <= 20),
  constraint reminder_deliveries_claim_check check (
    (status = 'claimed' and claim_token is not null and claim_expires is not null)
    or (status <> 'claimed' and claim_token is null)
  )
);

create unique index reminder_deliveries_claim_token_idx
  on public.reminder_deliveries (claim_token)
  where claim_token is not null;

create index reminder_deliveries_due_idx
  on public.reminder_deliveries (due_at, next_attempt_at nulls first, id)
  where status in ('queued', 'failed');

create table public.reminder_delivery_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  delivery_id uuid not null references public.reminder_deliveries (id) on delete cascade,
  status text not null,
  reason text,
  created_at timestamptz not null default now()
);

create index reminder_delivery_events_delivery_idx
  on public.reminder_delivery_events (delivery_id, created_at desc);

alter table public.reminder_deliveries enable row level security;
alter table public.reminder_deliveries force row level security;
alter table public.reminder_delivery_events enable row level security;
alter table public.reminder_delivery_events force row level security;

revoke all on table public.reminder_deliveries from public, anon, authenticated;
grant select on table public.reminder_deliveries to authenticated;
grant select, insert, update, delete on table public.reminder_deliveries to service_role;

revoke all on table public.reminder_delivery_events from public, anon, authenticated;
grant select on table public.reminder_delivery_events to authenticated;
grant select, insert, update, delete on table public.reminder_delivery_events to service_role;

create policy reminder_deliveries_select_own
  on public.reminder_deliveries
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy reminder_delivery_events_select_own
  on public.reminder_delivery_events
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create table public.reminder_email_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email_enabled boolean not null default false,
  unsubscribed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint reminder_email_preferences_consent_check check (
    unsubscribed_at is null or email_enabled = false
  )
);

alter table public.reminder_email_preferences enable row level security;
alter table public.reminder_email_preferences force row level security;

revoke all on table public.reminder_email_preferences from public, anon, authenticated;
grant select on table public.reminder_email_preferences to authenticated;
grant select, insert, update, delete on table public.reminder_email_preferences to service_role;

create policy reminder_email_preferences_select_own
  on public.reminder_email_preferences
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.reminder_email_consent(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.reminder_email_preferences
    where user_id = p_user_id
      and email_enabled
      and unsubscribed_at is null
  );
$$;

create or replace function public.reminder_delivery_event_owner()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner uuid;
begin
  select user_id into owner
  from public.reminder_deliveries
  where id = new.delivery_id;
  if owner is null or owner is distinct from new.user_id then
    raise exception 'delivery event owner mismatch' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger reminder_delivery_events_owner
  before insert or update on public.reminder_delivery_events
  for each row execute function public.reminder_delivery_event_owner();

create or replace function public.reminder_account_email(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select email from auth.users where id = p_user_id;
$$;

create or replace function public.enqueue_reminder_delivery(
  p_user_id uuid,
  p_reminder_key text,
  p_title text,
  p_due_at timestamptz,
  p_timezone text,
  p_idempotency_key text
) returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  account_email text;
  existing public.reminder_deliveries;
begin
  if p_user_id is null or p_due_at is null or coalesce(btrim(p_idempotency_key), '') = '' then
    return;
  end if;
  select email into account_email from auth.users where id = p_user_id;
  if account_email is null or position('@' in account_email) = 0 then
    account_email := '';
  end if;
  select * into existing
  from public.reminder_deliveries
  where user_id = p_user_id and idempotency_key = left(p_idempotency_key, 180);
  if found then
    if existing.status = 'cancelled' then
      update public.reminder_deliveries
      set status = 'queued',
          attempts = 0,
          next_attempt_at = now(),
          due_at = p_due_at,
          timezone = left(coalesce(nullif(btrim(p_timezone), ''), 'UTC'), 64),
          title = left(coalesce(p_title, ''), 140),
          reminder_key = left(coalesce(p_reminder_key, ''), 180),
          recipient = account_email,
          claim_token = null,
          claimed_at = null,
          claim_expires = null,
          claim_worker = null,
          last_error = null,
          updated_at = now()
      where id = existing.id
      returning * into existing;
      insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
      values (existing.user_id, existing.id, 'queued', 'reopened');
    end if;
    return next existing;
    return;
  end if;
  insert into public.reminder_deliveries (
    user_id, idempotency_key, reminder_key, recipient, title, due_at, timezone,
    status, attempts, next_attempt_at
  ) values (
    p_user_id,
    left(p_idempotency_key, 180),
    left(coalesce(p_reminder_key, ''), 180),
    account_email,
    left(coalesce(p_title, ''), 140),
    p_due_at,
    left(coalesce(nullif(btrim(p_timezone), ''), 'UTC'), 64),
    'queued',
    0,
    now()
  ) returning * into existing;
  insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
  values (existing.user_id, existing.id, 'queued', null);
  return next existing;
end;
$$;

create or replace function public.cancel_reminder_delivery(
  p_user_id uuid,
  p_idempotency_key text
) returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.reminder_deliveries;
begin
  update public.reminder_deliveries
  set status = 'cancelled',
      next_attempt_at = null,
      claim_token = null,
      claimed_at = null,
      claim_expires = null,
      claim_worker = null,
      updated_at = now()
  where user_id = p_user_id
    and idempotency_key = left(coalesce(p_idempotency_key, ''), 180)
    and status not in ('sent', 'in_app', 'cancelled')
  returning * into existing;
  if not found then
    return;
  end if;
  insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
  values (existing.user_id, existing.id, 'cancelled', 'cancelled');
  return next existing;
end;
$$;

create or replace function public.unsubscribe_reminder_deliveries(p_user_id uuid)
returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.reminder_deliveries;
begin
  for existing in
    update public.reminder_deliveries
    set status = 'unsubscribed',
        next_attempt_at = null,
        claim_token = null,
        claimed_at = null,
        claim_expires = null,
        claim_worker = null,
        last_error = null,
        updated_at = now()
    where user_id = p_user_id
      and status in ('queued', 'failed', 'claimed')
    returning *
  loop
    insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
    values (existing.user_id, existing.id, 'unsubscribed', 'unsubscribed');
    return next existing;
  end loop;
end;
$$;

create or replace function public.claim_reminder_deliveries(batch_size integer, worker text)
returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := least(greatest(coalesce(batch_size, 20), 1), 50);
begin
  update public.reminder_deliveries
  set status = 'failed',
      next_attempt_at = now(),
      claim_token = null,
      claimed_at = null,
      claim_expires = null,
      claim_worker = null,
      last_error = coalesce(last_error, 'claim expired'),
      updated_at = now()
  where status = 'claimed'
    and (claim_expires is null or claim_expires <= now());

  return query
  with due as (
    select id
    from public.reminder_deliveries
    where status in ('queued', 'failed')
      and attempts < 3
      and due_at is not null
      and due_at <= now()
      and (next_attempt_at is null or next_attempt_at <= now())
      and public.reminder_email_consent(user_id)
    order by next_attempt_at nulls first, due_at, id
    for update skip locked
    limit lim
  )
  update public.reminder_deliveries as delivery
  set status = 'claimed',
      claim_token = gen_random_uuid(),
      claimed_at = now(),
      claim_expires = now() + interval '2 minutes',
      claim_worker = left(coalesce(worker, ''), 80),
      updated_at = now()
  from due
  where delivery.id = due.id
  returning delivery.*;
end;
$$;

create or replace function public.settle_reminder_delivery(
  p_id uuid,
  p_claim_token uuid,
  p_status text,
  p_attempts integer,
  p_next_attempt_at timestamptz,
  p_last_error text,
  p_reason text
) returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.reminder_deliveries;
begin
  update public.reminder_deliveries
  set status = p_status,
      attempts = least(greatest(coalesce(p_attempts, 0), 0), 20),
      next_attempt_at = p_next_attempt_at,
      last_error = left(p_last_error, 180),
      claim_token = null,
      claimed_at = null,
      claim_expires = null,
      claim_worker = null,
      updated_at = now()
  where id = p_id
    and claim_token = p_claim_token
    and status = 'claimed'
    and claim_expires > now()
    and p_status in ('queued', 'in_app', 'sent', 'failed', 'unsubscribed', 'cancelled')
    and (
      p_status not in ('sent', 'in_app')
      or public.reminder_email_consent(public.reminder_deliveries.user_id)
    )
  returning * into existing;
  if not found then
    return;
  end if;
  insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
  values (existing.user_id, existing.id, existing.status, left(p_reason, 180));
  return next existing;
end;
$$;

create or replace function public.set_reminder_email_preference(
  p_user_id uuid,
  p_email_enabled boolean,
  p_unsubscribed_at timestamptz
) returns public.reminder_email_preferences
language plpgsql
security definer
set search_path = public
as $$
declare
  saved public.reminder_email_preferences;
  enabled boolean := coalesce(p_email_enabled, false) and p_unsubscribed_at is null;
  existing public.reminder_deliveries;
begin
  if p_user_id is null then
    return null;
  end if;
  insert into public.reminder_email_preferences (user_id, email_enabled, unsubscribed_at, updated_at)
  values (p_user_id, enabled, p_unsubscribed_at, now())
  on conflict (user_id) do update
  set email_enabled = excluded.email_enabled,
      unsubscribed_at = excluded.unsubscribed_at,
      updated_at = now()
  returning * into saved;
  if not enabled then
    for existing in
      update public.reminder_deliveries
      set status = case when p_unsubscribed_at is null then 'cancelled' else 'unsubscribed' end,
          next_attempt_at = null,
          claim_token = null,
          claimed_at = null,
          claim_expires = null,
          claim_worker = null,
          last_error = null,
          updated_at = now()
      where user_id = p_user_id
        and status in ('queued', 'failed', 'claimed')
      returning *
    loop
      insert into public.reminder_delivery_events (user_id, delivery_id, status, reason)
      values (existing.user_id, existing.id, existing.status, existing.status);
    end loop;
  end if;
  return saved;
end;
$$;

create or replace function public.replace_reminder_delivery(
  p_user_id uuid,
  p_previous_key text,
  p_reminder_key text,
  p_title text,
  p_due_at timestamptz,
  p_timezone text
) returns setof public.reminder_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  previous_idem text := left('delivery:' || coalesce(p_previous_key, ''), 180);
  next_idem text := left('delivery:' || coalesce(p_reminder_key, ''), 180);
begin
  if p_user_id is null or p_due_at is null or coalesce(btrim(p_reminder_key), '') = '' then
    return;
  end if;
  if not public.reminder_email_consent(p_user_id) then
    if coalesce(btrim(p_previous_key), '') <> '' then
      perform public.cancel_reminder_delivery(p_user_id, previous_idem);
    end if;
    return;
  end if;
  if coalesce(btrim(p_previous_key), '') <> '' and previous_idem is distinct from next_idem then
    perform public.cancel_reminder_delivery(p_user_id, previous_idem);
  end if;
  return query
  select *
  from public.enqueue_reminder_delivery(
    p_user_id,
    p_reminder_key,
    p_title,
    p_due_at,
    p_timezone,
    next_idem
  );
end;
$$;

revoke all on function public.reminder_delivery_event_owner() from public, anon, authenticated;
revoke all on function public.reminder_account_email(uuid) from public, anon, authenticated;
revoke all on function public.enqueue_reminder_delivery(uuid, text, text, timestamptz, text, text) from public, anon, authenticated;
revoke all on function public.cancel_reminder_delivery(uuid, text) from public, anon, authenticated;
revoke all on function public.unsubscribe_reminder_deliveries(uuid) from public, anon, authenticated;
revoke all on function public.claim_reminder_deliveries(integer, text) from public, anon, authenticated;
revoke all on function public.settle_reminder_delivery(uuid, uuid, text, integer, timestamptz, text, text) from public, anon, authenticated;
revoke all on function public.reminder_email_consent(uuid) from public, anon, authenticated;
revoke all on function public.set_reminder_email_preference(uuid, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.replace_reminder_delivery(uuid, text, text, text, timestamptz, text) from public, anon, authenticated;

grant execute on function public.reminder_account_email(uuid) to service_role;
grant execute on function public.enqueue_reminder_delivery(uuid, text, text, timestamptz, text, text) to service_role;
grant execute on function public.cancel_reminder_delivery(uuid, text) to service_role;
grant execute on function public.unsubscribe_reminder_deliveries(uuid) to service_role;
grant execute on function public.claim_reminder_deliveries(integer, text) to service_role;
grant execute on function public.settle_reminder_delivery(uuid, uuid, text, integer, timestamptz, text, text) to service_role;
grant execute on function public.reminder_email_consent(uuid) to service_role;
grant execute on function public.set_reminder_email_preference(uuid, boolean, timestamptz) to service_role;
grant execute on function public.replace_reminder_delivery(uuid, text, text, text, timestamptz, text) to service_role;

notify pgrst, 'reload schema';
