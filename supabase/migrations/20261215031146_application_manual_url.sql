alter table public.applications
  add column if not exists manual_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'applications_manual_url_len'
      and conrelid = 'public.applications'::regclass
  ) then
    alter table public.applications
      add constraint applications_manual_url_len
      check (
        manual_url is null
        or (char_length(manual_url) <= 500 and manual_url ~ '^https://')
      );
  end if;
end $$;

notify pgrst, 'reload schema';
