-- Daily shared-provider call budgets. No prompts, outputs, or credentials are stored.
begin;
create table public.ai_daily_budget (
  usage_day date primary key,
  attempts integer not null default 0 check (attempts between 0 and 120)
);
create table public.ai_account_daily_budget (
  usage_day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempts integer not null default 0 check (attempts between 0 and 12),
  primary key (usage_day, user_id)
);
alter table public.ai_daily_budget enable row level security;
alter table public.ai_account_daily_budget enable row level security;
revoke all on public.ai_daily_budget, public.ai_account_daily_budget from public, anon, authenticated;
grant select, insert, update, delete on public.ai_daily_budget, public.ai_account_daily_budget to service_role;

-- Use the DB clock, a transaction row lock on the global budget, and fixed
-- ceilings. Every actual outbound attempt, including retry/fallback, consumes
-- one slot; an unavailable RPC must cause a local-only response.
create function public.reserve_ai_attempt(p_user_id uuid)
returns boolean language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  d date := (now() at time zone 'UTC')::date;
  total integer;
  personal integer;
begin
  if p_user_id is null then return false; end if;
  insert into public.ai_daily_budget(usage_day) values(d) on conflict do nothing;
  select attempts into total from public.ai_daily_budget where usage_day=d for update;
  if total >= 120 then return false; end if;
  insert into public.ai_account_daily_budget(usage_day,user_id)
    values(d,p_user_id) on conflict do nothing;
  select attempts into personal from public.ai_account_daily_budget where usage_day=d and user_id=p_user_id for update;
  if personal >= 12 then return false; end if;
  update public.ai_daily_budget set attempts=attempts+1 where usage_day=d;
  update public.ai_account_daily_budget set attempts=attempts+1 where usage_day=d and user_id=p_user_id;
  -- Retain at most the recent week of counters when the service is active.
  delete from public.ai_account_daily_budget where usage_day < d-7;
  delete from public.ai_daily_budget where usage_day < d-7;
  return true;
end $$;
revoke all on function public.reserve_ai_attempt(uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_attempt(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
