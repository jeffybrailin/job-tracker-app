# Direct Gmail connection

Connect Gmail is an opt-in, read-only OAuth flow. It does not send mail and it
does not replace Apps Script. Apps Script credentials, triggers, and signed
ingestion stay independent. No schema migration, paid service, or external AI
is required.

The refresh grant is an encrypted HttpOnly cookie bound to the signed-in Grow
Track user, the site origin, and the server key. It expires in at most seven
days. Access tokens are not returned to the browser. Auth uses PKCE, a
user-bound state cookie, and same-origin mutations. Disconnect clears the
cookie and attempts Google revocation.

## Callback

The callback path is always `/api/gmail/callback`.

- Local: `http://localhost:3000/api/gmail/callback`
- Production, only after the owner opts in: `https://grow-track-go.vercel.app/api/gmail/callback`
- Preview: the signed-in status response shows the exact `redirectUri` for that host

Register that exact URL on the Google web client. Do not use a wildcard.

## Where it runs

- Localhost works when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY` are set.
- Vercel Preview uses its own branch or deployment host, or `GMAIL_OAUTH_REDIRECT_URI` when that value is the exact callback.
- Production stays off unless both `GROW_TRACK_GMAIL_OAUTH_ENABLED=true` and `GMAIL_OAUTH_REDIRECT_URI` are set to the production callback. This repository does not turn those on.

## Owner setup

1. Keep the Google consent screen in Testing. Add only your own account as a test user. Enable the Gmail API. Request only `https://www.googleapis.com/auth/gmail.readonly`.
2. Set the server-only variables above. Do not use `NEXT_PUBLIC` for the client secret. Do not paste secrets into chat, the browser console, or git.
3. Sign in to Grow Track and choose Connect Gmail. Confirm the connected address. The first sync runs while the dashboard is open.
4. Historical mail uses a 119-day window, pages of at most 10 messages, and continues while the tab is visible. Later syncs overlap the previous window by two days. Message ids are deduplicated with Apps Script.
5. Diagnostics on Email tracking show the connected account, last success, and counts. They do not show message bodies.

Closing the browser stops direct sync. Apps Script can keep running on its own trigger. Google may expire a Testing refresh token after seven days. Reconnect when that happens.

Synthetic tests do not prove a real mailbox sync. Public use still needs Google's restricted-scope verification before anyone other than a test user can connect.

## Restricted audience on hosted builds

A configured callback and credentials do not establish Google approval. Hosted
connect, callback, and sync routes require a confirmed sign-in email in the
server-only `GROW_TRACK_GMAIL_TEST_EMAILS` list until all applicable Google
restricted-scope verification and security assessment requirements are satisfied.
The public flag must remain off until then. Account history and Apps Script
tracking are unchanged. Existing direct connections outside the approved audience
can be disconnected, but cannot continue syncing. The public readiness endpoint
separates public enablement from restricted testing configuration.
