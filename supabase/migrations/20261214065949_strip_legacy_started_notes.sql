-- The history migration moved marker rows to started, but the note prefix
-- remained. Remove only that prefix. Applied rows are not touched.

update public.applications
set notes = btrim(substr(notes, 16))
where status = 'started'
  and notes like '[[gt:started]]%';
