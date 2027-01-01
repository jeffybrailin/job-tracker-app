# Automatic Gmail reminders and detected submissions

Settings → Reminders now shows automatic assessment/interview invitations from
both existing Apps Script sync and direct Gmail OAuth (private preview). Overview
uses the same event-derived reminders; no independent stored reminder is created,
so repeated mail or reschedules do not duplicate manual tasks. Personal reminders
are still available under the collapsed optional form. Overview shows Today's
Schedule with a countdown and a 24-hour, 1-hour, or 15-minute marker. The card
updates every minute while visible and after direct sync. Single exact dates/times
are shown in IST. A missing date or time is left blank. Indian campus messages without an explicit
zone may infer IST and visibly say so; ambiguous multiple dates, missing clocks,
unknown zones, cancellations or truncated schedule evidence stay in review.
Prior successful mail sync and exact due times remain valid. No new database
migration, external AI, sending email, or paid service is necessary.

Provider-specific receipt/assessment formats recognize IBM, Capgemini, Superset,
TCS, Infosys, Zoho, Accenture, Cognizant, HackerRank, HackerEarth, and SHL.
A campus forward is accepted when the company is explicit in the message.
Distinct requisitions are not merged. A confirmed receipt with no role still
appears under Applications → Applications detected from Gmail, labeled role not
confirmed. Uncertain messages stay in the review queue and do not change status.
Validated meeting and assessment links can be shown. Other links are omitted.
Past rounds do not appear as upcoming appointments. A receipt is not proof of
the current hiring stage.

Current installed Apps Script runs its own copy of Code.gs. Update to the
repository's current Code.gs if using the background script to obtain the expanded
campus/recruiter search, one bounded 119-day paginated backfill, and safe schedule excerpts; existing credentials and
15-minute trigger are retained. Do not paste credentials in chats. Direct Gmail
preview uses its own bounded, paginated history scan. Real authorization and
actual mailbox sync must be completed by the account owner.
