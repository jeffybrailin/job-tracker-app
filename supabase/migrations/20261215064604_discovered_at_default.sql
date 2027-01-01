-- Keep the first stored time when an ingester omits discovered_at.
-- Existing rows already have discovered_at. This does not rewrite them.

alter table public.jobs
  alter column discovered_at set default now();
