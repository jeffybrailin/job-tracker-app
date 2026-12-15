-- Application started / withdrawn, plus an append-only status history.
-- Existing applied rows are left unchanged so people can review them.

alter table public.applications drop constraint if exists applications_status_check;

alter table public.applications add constraint applications_status_check check (
  status in (
    'saved',
    'started',
    'applied',
    'assessment',
    'interview',
    'offer',
    'rejected',
    'withdrawn'
  )
);

create table public.application_status_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  previous_status text,
  new_status text not null,
  source text not null,
  email_event_id uuid references public.email_events (id) on delete set null,
  confidence numeric(5, 2),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint application_status_events_status_check check (
    new_status in (
      'saved',
      'started',
      'applied',
      'assessment',
      'interview',
      'offer',
      'rejected',
      'withdrawn'
    )
    and (
      previous_status is null
      or previous_status in (
        'saved',
        'started',
        'applied',
        'assessment',
        'interview',
        'offer',
        'rejected',
        'withdrawn'
      )
    )
  ),
  constraint application_status_events_source_check check (
    source in (
      'manual_confirmation',
      'email_confirmation',
      'portal_opened',
      'user_correction',
      'imported'
    )
  ),
  constraint application_status_events_confidence_check check (
    confidence is null or (confidence >= 0 and confidence <= 100)
  )
);

create index application_status_events_user_created_idx
  on public.application_status_events (user_id, created_at desc);

create index application_status_events_application_idx
  on public.application_status_events (application_id, created_at desc);

alter table public.application_status_events enable row level security;

revoke all on table public.application_status_events from public, anon, authenticated;
grant select, insert on table public.application_status_events to authenticated;
grant select, insert, update, delete on table public.application_status_events to service_role;

create policy "application_status_events_select_own"
  on public.application_status_events
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "application_status_events_insert_own"
  on public.application_status_events
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.applications
      where applications.id = application_id
        and applications.user_id = (select auth.uid())
    )
  );

-- Rows that used the interim note marker were saved, not submitted.
with moved as (
  update public.applications
  set
    status = 'started',
    notes = regexp_replace(notes, '^\[\[gt:started\]\][[:space:]]*', '')
  where status = 'saved'
    and notes like '[[gt:started]]%'
    and applied_at is null
  returning id, user_id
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
  'saved',
  'started',
  'imported',
  jsonb_build_object('legacy_marker', '[[gt:started]]')
from moved;

create or replace function public.apply_application_transition(
  p_user_id uuid,
  p_application_id uuid,
  p_job_id uuid,
  p_new_status text,
  p_source text,
  p_email_event_id uuid,
  p_confidence numeric,
  p_evidence jsonb,
  p_clear_applied_at boolean default false,
  p_allow_same_status_event boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.applications%rowtype;
begin
  if p_user_id is null then
    raise exception 'user required';
  end if;

  if (select auth.uid()) is not null and (select auth.uid()) is distinct from p_user_id then
    raise exception 'not allowed';
  end if;

  if p_new_status not in (
    'saved',
    'started',
    'applied',
    'assessment',
    'interview',
    'offer',
    'rejected',
    'withdrawn'
  ) then
    raise exception 'invalid status';
  end if;

  if p_source not in (
    'manual_confirmation',
    'email_confirmation',
    'portal_opened',
    'user_correction'
  ) then
    raise exception 'invalid source';
  end if;

  if p_confidence is not null and (p_confidence < 0 or p_confidence > 100) then
    raise exception 'invalid confidence';
  end if;

  if p_source = 'email_confirmation' then
    if p_email_event_id is null or not exists (
      select 1
      from public.email_events
      where id = p_email_event_id
        and user_id = p_user_id
    ) then
      raise exception 'A matched email is required before email confirmation.';
    end if;
  end if;

  if p_application_id is not null then
    select * into v_row
    from public.applications
    where id = p_application_id
      and user_id = p_user_id
    for update;

    if not found then
      raise exception 'Application not found';
    end if;
  elsif p_job_id is not null then
    select * into v_row
    from public.applications
    where user_id = p_user_id
      and job_id = p_job_id
    for update;

    if not found then
      insert into public.applications (user_id, job_id, status, applied_at)
      values (
        p_user_id,
        p_job_id,
        p_new_status,
        case when p_new_status = 'applied' then now() else null end
      )
      on conflict (user_id, job_id) do nothing
      returning * into v_row;

      if found then
        insert into public.application_status_events (
          application_id,
          user_id,
          previous_status,
          new_status,
          source,
          email_event_id,
          confidence,
          evidence
        ) values (
          v_row.id,
          p_user_id,
          null,
          p_new_status,
          p_source,
          p_email_event_id,
          p_confidence,
          coalesce(p_evidence, '{}'::jsonb)
        );
        return v_row.id;
      end if;

      select * into v_row
      from public.applications
      where user_id = p_user_id
        and job_id = p_job_id
      for update;

      if not found then
        raise exception 'Application not found';
      end if;
    end if;
  else
    insert into public.applications (user_id, job_id, status, applied_at)
    values (
      p_user_id,
      null,
      p_new_status,
      case when p_new_status = 'applied' then now() else null end
    )
    returning * into v_row;

    insert into public.application_status_events (
      application_id,
      user_id,
      previous_status,
      new_status,
      source,
      email_event_id,
      confidence,
      evidence
    ) values (
      v_row.id,
      p_user_id,
      null,
      p_new_status,
      p_source,
      p_email_event_id,
      p_confidence,
      coalesce(p_evidence, '{}'::jsonb)
    );
    return v_row.id;
  end if;

  if v_row.status = p_new_status then
    if p_allow_same_status_event and not exists (
      select 1
      from public.application_status_events
      where application_id = v_row.id
        and new_status = p_new_status
        and source = p_source
        and email_event_id is not distinct from p_email_event_id
    ) then
      insert into public.application_status_events (
        application_id,
        user_id,
        previous_status,
        new_status,
        source,
        email_event_id,
        confidence,
        evidence
      ) values (
        v_row.id,
        p_user_id,
        v_row.status,
        p_new_status,
        p_source,
        p_email_event_id,
        p_confidence,
        coalesce(p_evidence, '{}'::jsonb)
      );
    end if;
    return v_row.id;
  end if;

  update public.applications
  set
    status = p_new_status,
    applied_at = case
      when p_clear_applied_at then null
      when p_new_status = 'applied' and applied_at is null then now()
      else applied_at
    end
  where id = v_row.id
    and user_id = p_user_id;

  insert into public.application_status_events (
    application_id,
    user_id,
    previous_status,
    new_status,
    source,
    email_event_id,
    confidence,
    evidence
  ) values (
    v_row.id,
    p_user_id,
    v_row.status,
    p_new_status,
    p_source,
    p_email_event_id,
    p_confidence,
    coalesce(p_evidence, '{}'::jsonb)
  );

  return v_row.id;
end;
$$;

revoke all on function public.apply_application_transition(
  uuid, uuid, uuid, text, text, uuid, numeric, jsonb, boolean, boolean
) from public, anon;

grant execute on function public.apply_application_transition(
  uuid, uuid, uuid, text, text, uuid, numeric, jsonb, boolean, boolean
) to authenticated, service_role;

notify pgrst, 'reload schema';
