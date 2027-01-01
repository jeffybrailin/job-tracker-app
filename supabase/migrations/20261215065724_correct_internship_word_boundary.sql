-- The first backfill treated any title starting with "intern" as an internship,
-- so "Internal" roles were mislabeled. A whole word is required.
-- Titles that say both research and intern become research internships.

update public.jobs
set opportunity_type = 'job'
where opportunity_type = 'internship'
  and title !~* '\mintern(ship)?s?\M';

update public.jobs
set opportunity_type = 'research_internship'
where opportunity_type in ('job', 'internship')
  and title ~* '\mresearch'
  and title ~* '\mintern(ship)?s?\M';
