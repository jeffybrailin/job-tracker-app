# Automatic Gmail reminders and detected submissions

Settings → Reminders now shows automatic assessment/interview invitations from
both existing Apps Script sync and direct Gmail OAuth (private preview). Overview
uses the same event-derived reminders; no independent stored reminder is created,
so repeated mail or reschedules do not duplicate manual tasks. Personal reminders
are still available under the collapsed optional form. The card updates every
minute while visible and after direct sync. Single exact dates/times are shown
in IST, with a 24-hour indicator. Indian campus messages without an explicit
zone may infer IST and visibly say so; ambiguous multiple dates, missing clocks,
unknown zones, cancellations or truncated schedule evidence stay in review.
Prior successful mail sync and exact due times remain valid. No new database
migration, external AI, sending email, or paid service is necessary.

Provider-specific receipt/assessment formats now recognize IBM job reference
numbers and Capgemini/Superset submissions. Distinct IBM requisitions are not
merged into an unrelated tracked application. Unlinked, explicit receipts appear
in Applications → Applications detected from Gmail, and all classified events
appear in Email tracking. Past rounds do not appear as upcoming appointments.
An exact application receipt is not proof of a current stage.

Current installed Apps Script runs its own copy of Code.gs. Update to the
repository's current Code.gs if using the background script to obtain the expanded
campus/recruiter search, one bounded 119-day paginated backfill, and safe schedule excerpts; existing credentials and
15-minute trigger are retained. Do not paste credentials in chats. Direct Gmail
preview uses its own bounded, paginated history scan. Real authorization and
actual mailbox sync must be completed by the account owner.
