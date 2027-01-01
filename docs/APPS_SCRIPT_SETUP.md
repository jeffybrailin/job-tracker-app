# Apps Script recruitment mail

This is optional. It does not need a Google Cloud project, a paid host, a purchased domain, or an AI API. Gmail is not connected when you finish these steps until `syncRecruitingMail` has run once with your approval and Grow Track has accepted that sync.

The existing Gmail OAuth settings stay unused. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are still not required for this path.

## What the script is allowed to do

The manifest asks Google for read-only Gmail, the ability to call your Grow Track site, script storage, and an installable trigger. It does not ask to send, delete, or change mail. If the consent screen asks for those, stop and check that `appsscript.json` was pasted unchanged.

Each run looks at recent mail with the Gmail label `GrowTrack` or a recruiting word in the subject. It sends at most 10 messages. Each message includes the Gmail message and thread IDs, date, sender address, subject, and a snippet of at most 400 characters. The script reads up to 40 candidate messages locally using the advanced Gmail service. It skips attachments when extracting text. Only matching messages are forwarded. Keyword filters can miss invitations or match unrelated mail.

## Updating an existing installation for dashboard reminders

Deploy the matching server first. The existing mail-ingest endpoint requires its server-only Supabase admin configuration. Never paste a Supabase key into the script. Verify the endpoint in User Properties belongs to the intended Grow Track deployment.

Replace both Code.gs and appsscript.json in the existing project. The manifest enables the advanced Gmail service with the read-only scope. Keep the existing trigger and credential. Do not rerun install(). Run testConnection and then syncRecruitingMail. The test checks authentication only. A successful sync with zero messages cannot prove the reminder UI.

Open Overview after a new recruiting message. Look for Gmail reminders beside the search panel on desktop or above it on mobile. The visible page refreshes reminders every minute. The mailbox trigger runs every 15 minutes. Only newly ingested mail carries extracted times. The latest 250 Apps Script events are considered. Undated updates stay for seven days and timed reminders stay until one hour after the extracted time. Check the original email for the actual instructions, particularly after a schedule change in a different thread.

A single clear time in IST (India), UTC or GMT with a written date and year, an ISO date, today or tomorrow can produce a timestamp. Multiple times, missing zones and unsupported dates require checking Gmail. Display uses Indian time. Review unlinked invitations in Settings before choosing a tracked application. The dashboard does not create phone alarms, send outbound mail or mark an untracked role as Applied.

## Before you start

1. Sign in to Grow Track.
2. Open Settings.
3. The Connected accounts section still says Gmail is not connected. That remains true until a mailbox sync succeeds.
4. Generate an integration credential. Copy it immediately. Grow Track stores only a sealed copy and will not show the credential again.
5. Copy the installation instructions if you want them beside the editor.

You can disconnect and revoke the credential from Settings at any time. After that, the script’s signature is rejected.

## Create the script

1. Open [script.google.com](https://script.google.com) and create a new project. Name it Grow Track mail.
2. Select the default `Code.gs` file and replace its contents with `integrations/google-apps-script/Code.gs` from this repository.
3. In Project Settings, turn on “Show appsscript.json manifest file”.
4. Open `appsscript.json` and replace it with `integrations/google-apps-script/appsscript.json`.
5. Save the project.

## Store the credential

1. In `Code.gs`, find `install()`.
2. Replace `PASTE_ENDPOINT_HERE` with the endpoint from Settings. It looks like `https://your-host/api/agents/mail-ingest`. Local testing uses `http://localhost:3000/api/agents/mail-ingest` only if Apps Script can reach that computer, which a normal home computer does not allow. Use the deployed site for a real inbox.
3. Replace `PASTE_CREDENTIAL_HERE` with the credential you copied. It has the form `integration-id.secret`.
4. Choose `install` in the function menu and run it.
5. Approve the requested access. The Gmail line should be view-only.
6. Open the execution log. It should say the credential was stored in user properties.
7. Put both placeholders back into `install()` and save. The secret remains in Apps Script User Properties, not in the source.

`install` also creates one time-driven trigger that calls `syncRecruitingMail` every 15 minutes. Running `install` again does not add a second trigger. If the credential is already stored, do not run `install` again.

## Protected preview and production

Vercel preview deployments can ask for a protection secret before the request reaches Grow Track. That secret is not part of the mail credential.

1. In Vercel, copy the automation bypass for the preview. Do not commit it and do not paste it into chat.
2. If Script Properties or User Properties already contain `VERCEL_BYPASS_SECRET`, leave it. The script reads that name and `GROW_TRACK_VERCEL_BYPASS`. You do not need to run `install` again.
3. Otherwise run `setPreviewBypass` once, then delete the call from the editor and save. The value stays in Script Properties.
4. The script adds `x-vercel-protection-bypass` only when the endpoint host is one of the preview hosts in `TRUSTED_PREVIEW_HOSTS`. Production hosts never receive it.
5. For production, set the endpoint to `https://grow-track-go.vercel.app/api/agents/mail-ingest` by running `connect` with the existing credential. That host is not a trusted preview host, so the bypass header is omitted. Production does not need the preview bypass.
6. Run `clearPreviewBypass` when you no longer use a protected preview. `disconnect` clears User Properties and does not remove the bypass.

The current feature deployment is still a preview. Production at `https://grow-track-go.vercel.app` is the older `main` branch until you promote this branch.

## Test without treating Gmail as connected

1. Run `testConnection`.
2. The log should say a signed test reached Grow Track and that Gmail was not read.
3. Refresh Grow Track Settings. You should see the test time. The page still says Gmail is not connected.

A test only proves the credential and signature. It does not read the inbox.

## First mailbox sync

1. In Gmail, create a label named `GrowTrack` if you want a private set of recruiting threads. Apply it yourself. The script never changes labels.
2. Mail without that label is considered only when the subject contains words such as application, interview, assessment, offer, rescheduled, transcript, following up, or coding challenge.
3. The first run looks back two days. Later runs look back from the last success, with one day of overlap, and never more than seven days.
4. Run `syncRecruitingMail` once from the editor.
5. Refresh Settings. A “Last successful synchronization” time appears only after Grow Track accepts that run. That is the first authorized mailbox sync. The Connected accounts line for Gmail OAuth stays “Gmail is not connected” because this path is not OAuth.

Messages that name one saved application can move that application forward. A message that matches more than one application, or names no company, stays in “Review pending updates” and does not change a status. The review row shows the company, role, and proposed status. Confirming it requires you to choose one of your existing applications. Statuses do not move backward. A document request or a recruiter follow-up does not by itself change the status. The synchronization counts do not include message text.

## Pause and disconnect

- Run `pause` to keep the trigger but skip Gmail and the network. Run `resume` to allow the next trigger.
- Run `disconnect` to ask Grow Track to revoke the credential, delete the trigger, and clear User Properties. Also use “Disconnect and revoke” in Settings if the script could not reach the site.
- `status` prints whether a credential exists and the last sync time. It does not print the secret.

## If something fails

- Status 401: generate a new credential, run `install` again, and remove the secret from the source afterward.
- Status 409: the same signed request was sent twice. The next trigger uses a new nonce. A repeated Gmail message is ignored by message id.
- Status 429: the script sent more than 30 requests in an hour. Wait for the next trigger.
- The log never includes message text. Do not add `Logger.log` calls that print subjects or snippets.
