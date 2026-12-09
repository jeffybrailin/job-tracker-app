-- Profiles, public job listings, and per-user applications.

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  headline text not null default '',
  links_json jsonb not null default '{"linkedin":"","github":"","leetcode":"","portfolio":""}'::jsonb,
  parsed_resume_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  external_id text unique not null,
  company text not null,
  title text not null,
  location text not null default 'Remote',
  apply_url text not null,
  source_ats text not null,
  description_snippet text,
  posted_at timestamptz not null,
  is_stale boolean not null default false,
  created_at timestamptz not null default now()
);

create index jobs_posted_at_idx on public.jobs (posted_at desc);
create index jobs_is_stale_idx on public.jobs (is_stale);
create index jobs_company_idx on public.jobs (company);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  status text not null default 'saved' check (
    status in ('saved', 'applied', 'assessment', 'interview', 'offer', 'rejected')
  ),
  match_score integer check (match_score >= 0 and match_score <= 100),
  notes text not null default '',
  applied_at timestamptz,
  last_updated timestamptz not null default now(),
  constraint applications_user_id_job_id_key unique (user_id, job_id)
);

create index applications_job_id_idx on public.applications (job_id);

alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;

revoke all on table public.jobs from public, anon, authenticated;
grant select on table public.jobs to anon, authenticated;
grant select, insert, update, delete on table public.jobs to service_role;

revoke all on table public.applications from public, anon, authenticated;
grant select, insert, update, delete on table public.applications to authenticated;
grant select, insert, update, delete on table public.applications to service_role;

create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "jobs_select_public"
  on public.jobs
  for select
  to anon, authenticated
  using (true);

create policy "applications_select_own"
  on public.applications
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "applications_insert_own"
  on public.applications
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "applications_update_own"
  on public.applications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "applications_delete_own"
  on public.applications
  for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, full_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      ''
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin, service_role;

create or replace function public.update_updated_at_column()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'profiles' then
    new.updated_at = now();
  elsif tg_table_name = 'applications' then
    new.last_updated = now();
  end if;
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.update_updated_at_column();

create trigger applications_set_last_updated
  before update on public.applications
  for each row
  execute function public.update_updated_at_column();

grant execute on function public.update_updated_at_column() to authenticated, service_role;
