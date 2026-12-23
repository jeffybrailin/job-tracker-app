alter table public.applications
  add column if not exists removed_at timestamptz,
  add column if not exists manual_company text,
  add column if not exists manual_title text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'applications_manual_company_len'
      and conrelid = 'public.applications'::regclass
  ) then
    alter table public.applications
      add constraint applications_manual_company_len
      check (manual_company is null or char_length(manual_company) <= 160);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'applications_manual_title_len'
      and conrelid = 'public.applications'::regclass
  ) then
    alter table public.applications
      add constraint applications_manual_title_len
      check (manual_title is null or char_length(manual_title) <= 180);
  end if;
end $$;

create index if not exists applications_active_user_updated_idx
  on public.applications (user_id, last_updated desc)
  where removed_at is null;

with candidates as (
  select a.id, a.user_id, a.status as previous_status
  from public.applications a
  where a.status = 'started'
    and a.removed_at is null
    and exists (
      select 1
      from public.application_status_events e
      where e.application_id = a.id
        and e.source = 'imported'
        and e.evidence->>'legacy_marker' = '[[gt:started]]'
    )
    and not exists (
      select 1
      from public.application_status_events e
      where e.application_id = a.id
        and e.source in ('portal_opened', 'manual_confirmation', 'email_confirmation')
    )
),
updated as (
  update public.applications a
  set status = 'saved',
      applied_at = null
  from candidates c
  where a.id = c.id
    and a.status = 'started'
  returning a.id, a.user_id, c.previous_status
)
insert into public.application_status_events (
  application_id,
  user_id,
  previous_status,
  new_status,
  source,
  evidence
)
select
  id,
  user_id,
  previous_status,
  'saved',
  'imported',
  jsonb_build_object(
    'reason', 'legacy_marker_not_conclusive',
    'legacy_marker', '[[gt:started]]'
  )
from updated;

notify pgrst, 'reload schema';
