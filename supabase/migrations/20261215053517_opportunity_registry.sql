-- Opportunity fields, source registry, and private imports.
-- Existing job ids and application rows stay in place.
-- Unknown facts stay null. This migration does not invent stipends, deadlines, or eligibility.

alter table public.profiles
  add column if not exists student_profile_json jsonb not null default '{}'::jsonb;

alter table public.jobs
  add column if not exists opportunity_type text not null default 'job',
  add column if not exists organization_id uuid,
  add column if not exists organization_type text,
  add column if not exists country text,
  add column if not exists region text,
  add column if not exists work_arrangement text,
  add column if not exists remote_eligibility text,
  add column if not exists eligible_countries text[],
  add column if not exists eligibility_for_india text,
  add column if not exists education_level text,
  add column if not exists experience_level text,
  add column if not exists research_fields text[],
  add column if not exists required_skills text[],
  add column if not exists preferred_skills text[],
  add column if not exists official_source_url text,
  add column if not exists source_id uuid,
  add column if not exists published_at timestamptz,
  add column if not exists discovered_at timestamptz,
  add column if not exists last_verified_at timestamptz,
  add column if not exists application_opens_at timestamptz,
  add column if not exists application_deadline timestamptz,
  add column if not exists deadline_timezone text,
  add column if not exists program_start_date date,
  add column if not exists program_end_date date,
  add column if not exists duration_text text,
  add column if not exists compensation_type text,
  add column if not exists stipend_min numeric(12, 2),
  add column if not exists stipend_max numeric(12, 2),
  add column if not exists compensation_currency text,
  add column if not exists compensation_period text,
  add column if not exists funding_details text,
  add column if not exists travel_support text,
  add column if not exists accommodation_support text,
  add column if not exists visa_support text,
  add column if not exists required_documents text[],
  add column if not exists listing_status text not null default 'unverified',
  add column if not exists verification_status text not null default 'unverified',
  add column if not exists extraction_confidence numeric(5, 2),
  add column if not exists field_provenance jsonb not null default '{}'::jsonb,
  add column if not exists content_fingerprint text;

alter table public.jobs
  drop constraint if exists jobs_opportunity_type_check,
  add constraint jobs_opportunity_type_check check (
    opportunity_type in (
      'job',
      'internship',
      'research_internship',
      'research_assistantship',
      'fellowship',
      'scholarship',
      'hackathon',
      'competition',
      'graduate_program',
      'apprenticeship',
      'visiting_program',
      'other'
    )
  ),
  drop constraint if exists jobs_listing_status_check,
  add constraint jobs_listing_status_check check (
    listing_status in ('upcoming', 'open', 'closing_soon', 'closed', 'expired', 'removed', 'unverified')
  ),
  drop constraint if exists jobs_verification_status_check,
  add constraint jobs_verification_status_check check (
    verification_status in ('verified_source', 'unverified', 'needs_review')
  ),
  drop constraint if exists jobs_eligibility_for_india_check,
  add constraint jobs_eligibility_for_india_check check (
    eligibility_for_india is null
    or eligibility_for_india in ('stated_open', 'stated_restricted', 'unclear')
  ),
  drop constraint if exists jobs_work_arrangement_check,
  add constraint jobs_work_arrangement_check check (
    work_arrangement is null
    or work_arrangement in ('onsite', 'hybrid', 'remote')
  ),
  drop constraint if exists jobs_remote_eligibility_check,
  add constraint jobs_remote_eligibility_check check (
    remote_eligibility is null
    or remote_eligibility in ('india', 'not_stated', 'restricted')
  ),
  drop constraint if exists jobs_extraction_confidence_check,
  add constraint jobs_extraction_confidence_check check (
    extraction_confidence is null
    or (extraction_confidence >= 0 and extraction_confidence <= 100)
  );

-- Publication date is unknown for rows ingested before this column existed.
update public.jobs
set discovered_at = created_at
where discovered_at is null;

update public.jobs
set listing_status = case when is_stale then 'expired' else 'open' end,
    verification_status = case
      when source_ats in ('greenhouse', 'lever', 'ashby') then 'verified_source'
      else 'unverified'
    end
where listing_status = 'unverified';

update public.jobs
set opportunity_type = 'research_internship'
where opportunity_type = 'job'
  and title ~* '\mresearch\M'
  and title ~* '\mintern';

update public.jobs
set opportunity_type = 'internship'
where opportunity_type = 'job'
  and title ~* '\mintern';

update public.jobs
set opportunity_type = 'fellowship'
where opportunity_type = 'job'
  and title ~* '\mfellow';

update public.jobs
set opportunity_type = 'hackathon'
where opportunity_type = 'job'
  and title ~* '\mhackathon\M';

update public.jobs
set country = 'India'
where country is null
  and (
    city in (
      'Bengaluru', 'Chennai', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi NCR', 'Coimbatore'
    )
    or location ~* '\mindia\M|bengaluru|bangalore|chennai|hyderabad|\mpune\M|mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad'
  );

-- A bare "remote" location is not evidence the role is available in India.
update public.jobs
set city = 'Remote',
    country = null,
    work_arrangement = 'remote',
    remote_eligibility = 'not_stated'
where city = 'Remote India'
  and location !~* '\mindia\M|bengaluru|bangalore|chennai|hyderabad|\mpune\M|mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|coimbatore'
  and location ~* '\mremote\M|\manywhere\M';

update public.jobs
set work_arrangement = 'remote',
    remote_eligibility = 'india'
where country = 'India'
  and location ~* '\mremote\M'
  and work_arrangement is null;

update public.jobs
set work_arrangement = 'onsite'
where country = 'India'
  and work_arrangement is null
  and city <> 'Remote India'
  and location !~* '\mremote\M';

alter table public.jobs
  add column if not exists search_document tsvector
  generated always as (
    to_tsvector(
      'simple',
      coalesce(title, '') || ' ' ||
      coalesce(company, '') || ' ' ||
      coalesce(location, '') || ' ' ||
      coalesce(city, '') || ' ' ||
      coalesce(role_category, '') || ' ' ||
      coalesce(opportunity_type, '') || ' ' ||
      left(coalesce(description_snippet, ''), 700)
    )
  ) stored;

create index if not exists jobs_search_document_idx
  on public.jobs using gin (search_document);

create index if not exists jobs_opportunity_posted_idx
  on public.jobs (opportunity_type, posted_at desc);

create index if not exists jobs_listing_status_idx
  on public.jobs (listing_status, posted_at desc);

create index if not exists jobs_deadline_idx
  on public.jobs (application_deadline)
  where application_deadline is not null;

create index if not exists jobs_apply_url_idx
  on public.jobs (apply_url);

create index if not exists jobs_fingerprint_idx
  on public.jobs (content_fingerprint)
  where content_fingerprint is not null;

create index if not exists jobs_country_idx
  on public.jobs (country)
  where country is not null;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website text,
  logo_url text,
  organization_type text not null default 'employer',
  industry text,
  headquarters text,
  operating_locations text[],
  company_size text,
  startup_stage text,
  funding_stage text,
  investors text[],
  careers_url text,
  country text,
  verified_active_openings integer,
  last_hiring_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_type_check check (
    organization_type in (
      'employer', 'startup', 'university', 'research_institute', 'government',
      'accelerator', 'investor', 'scholarship_provider', 'fellowship_provider', 'other'
    )
  ),
  constraint organizations_name_key unique (name)
);

create table if not exists public.sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  organization_id uuid references public.organizations (id) on delete set null,
  source_url text not null,
  source_type text not null,
  provider text not null,
  external_key text not null,
  country text,
  categories text[] not null default '{}',
  enabled boolean not null default false,
  polling_interval_hours integer not null default 6,
  last_attempted_at timestamptz,
  last_successful_at timestamptz,
  consecutive_failures integer not null default 0,
  discovered_count integer not null default 0,
  health text not null default 'unknown',
  access_notes text,
  terms_review_status text not null default 'pending',
  rate_limit_per_minute integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sources_provider_key unique (provider, external_key),
  constraint sources_type_check check (
    source_type in ('job_board_api', 'rss', 'announcement_page', 'manual')
  ),
  constraint sources_terms_check check (
    terms_review_status in ('pending', 'permitted', 'rejected')
  ),
  constraint sources_health_check check (
    health in ('unknown', 'ok', 'degraded', 'down')
  ),
  constraint sources_enabled_terms_check check (
    enabled = false or terms_review_status = 'permitted'
  ),
  constraint sources_interval_check check (polling_interval_hours between 1 and 168),
  constraint sources_failures_check check (consecutive_failures >= 0)
);

alter table public.jobs
  drop constraint if exists jobs_organization_id_fkey,
  add constraint jobs_organization_id_fkey
    foreign key (organization_id) references public.organizations (id) on delete set null,
  drop constraint if exists jobs_source_id_fkey,
  add constraint jobs_source_id_fkey
    foreign key (source_id) references public.sources (id) on delete set null;

create index if not exists sources_enabled_idx
  on public.sources (enabled, provider);

create table if not exists public.source_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.sources (id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null,
  discovered_count integer,
  error text,
  checkpoint jsonb not null default '{}'::jsonb,
  constraint source_runs_status_check check (
    status in ('running', 'succeeded', 'failed', 'skipped')
  )
);

create index if not exists source_runs_source_started_idx
  on public.source_runs (source_id, started_at desc);

create table if not exists public.opportunity_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_url text,
  pasted_text text,
  title text,
  organization_name text,
  review_status text not null default 'needs_review',
  extracted jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint opportunity_imports_review_check check (
    review_status in ('needs_review', 'saved_private', 'rejected')
  ),
  constraint opportunity_imports_text_len check (
    pasted_text is null or char_length(pasted_text) <= 8000
  )
);

create index if not exists opportunity_imports_user_idx
  on public.opportunity_imports (user_id, created_at desc);

create table if not exists public.opportunity_dismissals (
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

alter table public.organizations enable row level security;
alter table public.sources enable row level security;
alter table public.source_runs enable row level security;
alter table public.opportunity_imports enable row level security;
alter table public.opportunity_dismissals enable row level security;

revoke all on table public.organizations from public, anon, authenticated;
revoke all on table public.sources from public, anon, authenticated;
revoke all on table public.source_runs from public, anon, authenticated;
revoke all on table public.opportunity_imports from public, anon, authenticated;
revoke all on table public.opportunity_dismissals from public, anon, authenticated;

grant select on table public.organizations to authenticated;
grant select on table public.sources to authenticated;
grant select on table public.source_runs to authenticated;
grant select, insert, update, delete on table public.organizations to service_role;
grant select, insert, update, delete on table public.sources to service_role;
grant select, insert, update, delete on table public.source_runs to service_role;

grant select, insert, update, delete on table public.opportunity_imports to authenticated, service_role;
grant select, insert, update, delete on table public.opportunity_dismissals to authenticated, service_role;

create policy "organizations_read"
  on public.organizations
  for select
  to authenticated
  using (true);

create policy "sources_read"
  on public.sources
  for select
  to authenticated
  using (true);

create policy "source_runs_read"
  on public.source_runs
  for select
  to authenticated
  using (true);

create policy "opportunity_imports_select_own"
  on public.opportunity_imports
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "opportunity_imports_insert_own"
  on public.opportunity_imports
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "opportunity_imports_update_own"
  on public.opportunity_imports
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "opportunity_imports_delete_own"
  on public.opportunity_imports
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "opportunity_dismissals_select_own"
  on public.opportunity_dismissals
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "opportunity_dismissals_insert_own"
  on public.opportunity_dismissals
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "opportunity_dismissals_delete_own"
  on public.opportunity_dismissals
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Boards already fetched by scripts/fetch_jobs.py through public list APIs.
insert into public.organizations (name, organization_type, website, careers_url)
values
  ('Razorpay', 'startup', 'https://razorpay.com', 'https://boards.greenhouse.io/razorpay'),
  ('Postman', 'employer', 'https://www.postman.com', 'https://boards.greenhouse.io/postman'),
  ('BrowserStack', 'employer', 'https://www.browserstack.com', 'https://boards.greenhouse.io/browserstack'),
  ('Freshworks', 'employer', 'https://www.freshworks.com', 'https://boards.greenhouse.io/freshworks'),
  ('Stripe', 'employer', 'https://stripe.com', 'https://boards.greenhouse.io/stripe'),
  ('Figma', 'employer', 'https://www.figma.com', 'https://boards.greenhouse.io/figma'),
  ('Atlassian', 'employer', 'https://www.atlassian.com', 'https://boards.greenhouse.io/atlassian'),
  ('Spotify', 'employer', 'https://www.spotify.com', 'https://jobs.lever.co/spotify'),
  ('Netflix', 'employer', 'https://jobs.netflix.com', 'https://jobs.lever.co/netflix'),
  ('Palantir', 'employer', 'https://www.palantir.com', 'https://jobs.lever.co/palantir'),
  ('Notion', 'startup', 'https://www.notion.so', 'https://jobs.ashbyhq.com/notion'),
  ('Ramp', 'startup', 'https://ramp.com', 'https://jobs.ashbyhq.com/ramp'),
  ('Linear', 'startup', 'https://linear.app', 'https://jobs.ashbyhq.com/linear'),
  ('Vercel', 'startup', 'https://vercel.com', 'https://jobs.ashbyhq.com/vercel')
on conflict (name) do nothing;

insert into public.sources (
  name, organization_id, source_url, source_type, provider, external_key,
  categories, enabled, polling_interval_hours, terms_review_status, access_notes, rate_limit_per_minute
)
select
  org.name || ' careers',
  org.id,
  org.careers_url,
  'job_board_api',
  seed.provider,
  seed.external_key,
  array['job', 'internship']::text[],
  true,
  4,
  'permitted',
  'Public job-board list API. Listing reads do not use an API key. Grow Track does not submit applications through the API.',
  30
from (
  values
    ('greenhouse', 'razorpay', 'Razorpay'),
    ('greenhouse', 'postman', 'Postman'),
    ('greenhouse', 'browserstack', 'BrowserStack'),
    ('greenhouse', 'freshworks', 'Freshworks'),
    ('greenhouse', 'stripe', 'Stripe'),
    ('greenhouse', 'figma', 'Figma'),
    ('greenhouse', 'atlassian', 'Atlassian'),
    ('lever', 'spotify', 'Spotify'),
    ('lever', 'netflix', 'Netflix'),
    ('lever', 'palantir', 'Palantir'),
    ('ashby', 'notion', 'Notion'),
    ('ashby', 'ramp', 'Ramp'),
    ('ashby', 'linear', 'Linear'),
    ('ashby', 'vercel', 'Vercel')
) as seed(provider, external_key, org_name)
join public.organizations org on org.name = seed.org_name
on conflict (provider, external_key) do nothing;
