-- Hosted Supabase installs this event trigger; it is absent in plain Postgres.
-- Keep the existing automatic RLS trigger and function body intact.
begin;
do $migration$
declare
  trigger_function regprocedure := to_regprocedure('public.rls_auto_enable()');
begin
  if trigger_function is null then
    return;
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_event_trigger t on t.evtfoid = p.oid
    where p.oid = trigger_function
      and p.prorettype = 'event_trigger'::regtype
      and p.prosecdef
      and t.evtname = 'ensure_rls'
      and t.evtenabled <> 'D'
  ) then
    raise exception 'Unexpected rls_auto_enable definition; review manually';
  end if;
  execute 'revoke execute on function public.rls_auto_enable() from PUBLIC, anon, authenticated';
  if has_function_privilege('anon', trigger_function, 'EXECUTE')
     or has_function_privilege('authenticated', trigger_function, 'EXECUTE') then
    raise exception 'Unexpected inherited auto-RLS EXECUTE privilege; review manually';
  end if;
end
$migration$;
commit;
