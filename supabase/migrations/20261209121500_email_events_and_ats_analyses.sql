-- Mail intelligence events, ATS tailoring runs, and applications that start from mail.

alter table public.applications
  alter column job_id drop not null;

create table public.email_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  application_id uuid references public.applications (id) on delete set null,
  sender text not null default '',
  subject text not null,
  raw_snippet text not null,
  detected_company text not null,
  detected_role text not null default '',
  classified_stage text not null check (
    classified_stage in (
      'applied',
      'assessment',
      'interview',
      'offer',
      'rejected',
      'general_update'
    )
  ),
  action_required text not null default '',
  deadline_at timestamptz,
  confidence_score int not null default 90,
  agent_trace_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index email_events_user_created_idx
  on public.email_events (user_id, created_at desc);

create table public.ats_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  target_company text not null default '',
  target_role text not null default '',
  jd_text text not null,
  ats_score int not null check (ats_score >= 0 and ats_score <= 100),
  matched_keywords jsonb not null default '[]'::jsonb,
  missing_keywords jsonb not null default '[]'::jsonb,
  tailored_summary text not null default '',
  tailored_bullets_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index ats_analyses_user_created_idx
  on public.ats_analyses (user_id, created_at desc);

alter table public.email_events enable row level security;
alter table public.ats_analyses enable row level security;

revoke all on table public.email_events from public, anon, authenticated;
grant select, insert, update, delete on table public.email_events to authenticated;
grant select, insert, update, delete on table public.email_events to service_role;

revoke all on table public.ats_analyses from public, anon, authenticated;
grant select, insert, update, delete on table public.ats_analyses to authenticated;
grant select, insert, update, delete on table public.ats_analyses to service_role;

create policy "email_events_select_own"
  on public.email_events for select to authenticated
  using (auth.uid() = user_id);

create policy "email_events_insert_own"
  on public.email_events for insert to authenticated
  with check (auth.uid() = user_id);

create policy "email_events_update_own"
  on public.email_events for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "email_events_delete_own"
  on public.email_events for delete to authenticated
  using (auth.uid() = user_id);

create policy "ats_analyses_select_own"
  on public.ats_analyses for select to authenticated
  using (auth.uid() = user_id);

create policy "ats_analyses_insert_own"
  on public.ats_analyses for insert to authenticated
  with check (auth.uid() = user_id);

create policy "ats_analyses_update_own"
  on public.ats_analyses for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "ats_analyses_delete_own"
  on public.ats_analyses for delete to authenticated
  using (auth.uid() = user_id);
