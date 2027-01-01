# Direct Gmail connection (private preview)

This is an opt-in test, not public OAuth verification or an email sender. Existing
Apps Script credentials, triggers and signed ingestion remain separate. No schema
migration, paid service, Gmail sending permission or external AI is required.

## Owner setup
1. Use the Vercel Preview deployment for branch `feat/gmail-oauth-preview`. Keep
   the Google Cloud OAuth consent screen in Testing, add your own Gmail under Test
   users, enable Gmail API and select only
   `https://www.googleapis.com/auth/gmail.readonly`.
2. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and existing
   `SUPABASE_SERVICE_ROLE_KEY` as **server-only Preview variables**, no NEXT_PUBLIC.
   Leave production unchanged. Never paste secrets into a chat, browser console or commit.
3. Open the preview via one stable branch alias. In Google Auth Platform → Clients
   → web client → Authorized redirect URIs, add the **exact preview origin +
   /api/gmail/callback**. The status endpoint /api/gmail/status shows
   the exact redirect URI for a signed-in request. Do not use wildcard URLs.
   If choosing a different custom preview alias, set `GMAIL_OAUTH_REDIRECT_URI`
   to that exact HTTPS callback URL, not a generic or wildcard origin, then redeploy.
4. Sign into Grow Track normally. In Email tracking or Settings, click Connect Gmail
   and complete Google's consent yourself. Check the connected email address, then wait for the automatic first sync and
   Overview reminders. No email paste or import button is required. Existing Apps Script sync also deduplicates using the
   user id and Gmail message id. Verify with two separate test accounts before
   expanding access.

## Privacy, scope and limits
The preview keeps the encrypted refresh grant in a host-only, HttpOnly, Secure
cookie, isolated by authenticated Grow Track user, origin and server key. It
expires in at most seven days; Google's external Testing refresh tokens can expire
after seven days as well. **Connection is browser-specific**, not a cross-device
server-side credential vault; there is deliberately no new database table.
Access tokens are short-lived and never returned to JavaScript. Auth uses PKCE,
state bound to the signed-in user and exact callback, and same-origin mutations.
Opening another user's account does not authorize its Gmail. Disconnect clears
the local grant and attempts Google revocation; manual revocation is possible
at https://myaccount.google.com/connections if that request fails.

The dashboard starts a bounded sync when visible and at 15-minute intervals;
the retry control is shown only if automatic sync fails, and is throttled to one attempt per minute. A fixed recruitment-focused
Gmail search over the recent 119 days on the first versioned scan retrieves at most 10 candidates per page,
continuing automatically in bounded one-minute pages while visible; after a complete scan later windows overlap by two days to capture delayed mail. Existing message IDs deduplicate across Apps Script
and direct OAuth. Only sender, subject, timestamp, identifiers and a short redacted recruitment excerpt are stored. Relevant scheduling messages may be read locally using a bounded MIME text projection to find details beyond the Gmail snippet; no attachment downloads, email sending, labeling, deletion, or Gemini/Groq transfer. Uncertain
matches stay in review; only uniquely matched, eligible transitions update status.
Date-time uncertainty stays visible as a review item. Closing the app stops this
direct flow; existing configured Apps Script remains the independent background option.

Google Gmail read-only is a restricted scope. Keep this limited to owner/test
accounts. Public use requires appropriate Google verification, applicable security
assessment, privacy disclosure and retention/deletion review. No public release
or hosted OAuth success is claimed by synthetic tests.
See https://developers.google.com/identity/protocols/oauth2/web-server and
https://developers.google.com/workspace/gmail/api/auth/scopes.
