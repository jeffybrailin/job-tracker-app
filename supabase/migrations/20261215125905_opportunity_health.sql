-- Opportunity health is separate from application status.
-- Existing application rows, job ids, and listing text are left in place.
-- A null availability_state means the health agent has not checked that row.

alter table public.jobs
  add column if not exists availability_state text,
  add column if not exists link_health text,
  add column if not exists health_checked_at timestamptz,
  add column if not exists health_http_status integer,
  add column if not exists health_final_url text,
  add column if not exists health_method text,
  add column if not exists health_confidence text,
  add column if not exists health_evidence text,
  add column if not exists health_failure text,
  add column if not exists health_etag text;

alter table public.jobs
  drop constraint if exists jobs_availability_state_check,
  add constraint jobs_availability_state_check check (
    availability_state is null
    or availability_state in (
      'open', 'closing_soon', 'closed', 'expired', 'upcoming',
      'paused', 'unknown', 'requires_manual'
    )
  ),
  drop constraint if exists jobs_link_health_check,
  add constraint jobs_link_health_check check (
    link_health is null
    or link_health in (
      'working', 'redirected', 'broken', 'access_restricted',
      'timed_out', 'suspicious_redirect', 'requires_verification'
    )
  ),
  drop constraint if exists jobs_health_confidence_check,
  add constraint jobs_health_confidence_check check (
    health_confidence is null
    or health_confidence in ('high', 'medium', 'low')
  );

create index if not exists jobs_health_checked_idx
  on public.jobs (health_checked_at)
  where source_ats <> 'mail';

create index if not exists jobs_availability_state_idx
  on public.jobs (availability_state)
  where availability_state is not null;

create table if not exists public.opportunity_health_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',
  checked_count integer not null default 0,
  constraint opportunity_health_runs_status_check check (status in ('running', 'finished', 'failed'))
);

create unique index if not exists opportunity_health_one_running
  on public.opportunity_health_runs (status)
  where status = 'running';

create table if not exists public.opportunity_health_checks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  checked_at timestamptz not null default now(),
  method text not null,
  http_status integer,
  source_url text,
  final_url text,
  availability_state text not null,
  link_health text not null,
  confidence text not null,
  evidence text,
  failure_reason text,
  previous_availability text,
  new_availability text,
  etag text,
  constraint opportunity_health_checks_availability_check check (
    availability_state in (
      'open', 'closing_soon', 'closed', 'expired', 'upcoming',
      'paused', 'unknown', 'requires_manual'
    )
  ),
  constraint opportunity_health_checks_link_check check (
    link_health in (
      'working', 'redirected', 'broken', 'access_restricted',
      'timed_out', 'suspicious_redirect', 'requires_verification'
    )
  ),
  constraint opportunity_health_checks_confidence_check check (
    confidence in ('high', 'medium', 'low')
  )
);

create index if not exists opportunity_health_checks_job_idx
  on public.opportunity_health_checks (job_id, checked_at desc);

create table if not exists public.opportunity_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  kind text not null,
  dedupe_key text not null,
  summary text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint opportunity_notices_kind_check check (
    kind in (
      'listing_closed', 'deadline_passed', 'link_broken', 'link_changed',
      'saved_updated', 'followed_company_hiring'
    )
  ),
  constraint opportunity_notices_user_dedupe_key unique (user_id, dedupe_key)
);

create index if not exists opportunity_notices_user_idx
  on public.opportunity_notices (user_id, created_at desc);

create table if not exists public.organization_follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, organization_id)
);

alter table public.opportunity_health_runs enable row level security;
alter table public.opportunity_health_checks enable row level security;
alter table public.opportunity_notices enable row level security;
alter table public.organization_follows enable row level security;

revoke all on table public.opportunity_health_runs from public, anon, authenticated;
revoke all on table public.opportunity_health_checks from public, anon, authenticated;
revoke all on table public.opportunity_notices from public, anon, authenticated;
revoke all on table public.organization_follows from public, anon, authenticated;

grant select, insert, update, delete on table public.opportunity_health_runs to service_role;
grant select, insert, update, delete on table public.opportunity_health_checks to service_role;
grant select on table public.opportunity_health_checks to authenticated;
grant select on table public.opportunity_notices to authenticated;
grant update (read_at) on table public.opportunity_notices to authenticated;
grant select, insert, update, delete on table public.opportunity_notices to service_role;
grant select, insert, delete on table public.organization_follows to authenticated;
grant select, insert, update, delete on table public.organization_follows to service_role;

create policy "opportunity_health_checks_read"
  on public.opportunity_health_checks
  for select
  to authenticated
  using (true);

create policy "opportunity_notices_select_own"
  on public.opportunity_notices
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "opportunity_notices_update_own"
  on public.opportunity_notices
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "organization_follows_select_own"
  on public.organization_follows
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "organization_follows_insert_own"
  on public.organization_follows
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "organization_follows_delete_own"
  on public.organization_follows
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
