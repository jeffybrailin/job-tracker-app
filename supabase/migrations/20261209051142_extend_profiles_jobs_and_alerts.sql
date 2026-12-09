-- Milestone 2: GitHub proof-of-work, India alert preferences, job facets, and alert rows.

alter table public.profiles
  add column github_data_json jsonb not null default '{}'::jsonb,
  add column alert_preferences_json jsonb not null default '{"roles":[],"experience":[],"locations":[],"enabled":true}'::jsonb;

alter table public.jobs
  add column role_category text not null default 'Software Engineering',
  add column experience_band text not null default '0-2 yrs',
  add column city text not null default 'Remote India',
  add column company_type text not null default 'Startup',
  add column source_portal text not null default 'Direct Career Portal',
  add column freshness_status text not null default 'Fresh (<7d)';

alter table public.jobs
  add constraint jobs_freshness_status_check
  check (
    freshness_status in (
      'New (<24h)',
      'Fresh (<7d)',
      'Aging (7-30d)',
      'Stale (>30d)'
    )
  );

create index if not exists jobs_city_experience_role_idx
  on public.jobs (city, experience_band, role_category);

create index if not exists jobs_posted_at_idx
  on public.jobs (posted_at desc);

create table public.job_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  is_read boolean not null default false,
  matched_reason text not null default '',
  created_at timestamptz not null default now(),
  constraint job_alerts_user_id_job_id_key unique (user_id, job_id)
);

alter table public.job_alerts enable row level security;

revoke all on table public.job_alerts from public, anon, authenticated;
grant select, insert, update, delete on table public.job_alerts to authenticated;
grant select, insert, update, delete on table public.job_alerts to service_role;

create policy "job_alerts_select_own"
  on public.job_alerts
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "job_alerts_insert_own"
  on public.job_alerts
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "job_alerts_update_own"
  on public.job_alerts
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "job_alerts_delete_own"
  on public.job_alerts
  for delete
  to authenticated
  using (auth.uid() = user_id);
