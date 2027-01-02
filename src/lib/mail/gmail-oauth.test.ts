import test from "node:test";
import assert from "node:assert/strict";
import { addSyncCounts, beginOAuth, verifyOAuth, gmailConfig, gmailAudienceAllowed, GMAIL_SCOPE, makeGrant, encodeGrant, decodeGrant, syncDue, sameOrigin } from "./gmail-oauth.ts";
import { exchangeCode, getRecruitingMessage, listRecruitingIds, refreshAccess, revokeGrant } from "./gmail-api.ts";
import { roundTime, mailReminders } from "./rounds.ts";

const origin = "https://grow-track-preview.vercel.app";
const env = { VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "grow-track-preview.vercel.app", GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "fixture-secret", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key" };
const cfg = gmailConfig(origin, env)!;
const now = Date.parse("2027-01-01T12:00:00Z");

test("preview allowlist, no production, no attacker redirect, explicit local callback", () => {
  assert.equal(cfg.redirectUri, origin + "/api/gmail/callback");
  assert.equal(gmailConfig("https://evil.example", env), null);
  assert.equal(gmailConfig(origin, { ...env, VERCEL_ENV: "production" }), null);
  assert.equal(gmailConfig(origin, { ...env, GMAIL_OAUTH_REDIRECT_URI: origin + "/wrong" }), null);
  assert.equal(sameOrigin("https://evil.example", cfg), false);
  assert.equal(sameOrigin(origin, cfg), true);
  const local = gmailConfig("http://localhost:3000", { GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "fixture-secret", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key" });
  assert.equal(local?.redirectUri, "http://localhost:3000/api/gmail/callback");
  const prod = "https://grow-track-go.vercel.app";
  const base = { VERCEL_ENV: "production", GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "fixture-secret", SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key" };
  assert.equal(gmailConfig(prod, base), null);
  assert.equal(gmailConfig(prod, { ...base, GROW_TRACK_GMAIL_OAUTH_ENABLED: "true" }), null);
  const enabled = gmailConfig(prod, { ...base, GROW_TRACK_GMAIL_OAUTH_ENABLED: "true", GMAIL_OAUTH_REDIRECT_URI: prod + "/api/gmail/callback" });
  assert.equal(enabled?.redirectUri, prod + "/api/gmail/callback");
  assert.equal(gmailConfig("https://evil.example", { ...base, GROW_TRACK_GMAIL_OAUTH_ENABLED: "true", GMAIL_OAUTH_REDIRECT_URI: prod + "/api/gmail/callback" }), null);
});

test("deployed Gmail requires verified public approval or an exact confirmed test account", () => {
  const pilot = { VERCEL_ENV: "production", GROW_TRACK_GMAIL_TEST_EMAILS: "owner@example.invalid" };
  assert.equal(gmailAudienceAllowed(origin, "owner@example.invalid", true, pilot), true);
  assert.equal(gmailAudienceAllowed(origin, "owner@example.invalid", false, pilot), false);
  assert.equal(gmailAudienceAllowed(origin, "other@example.invalid", true, pilot), false);
  assert.equal(gmailAudienceAllowed(origin, "owner@example.invalid", true, {VERCEL_ENV:"production"}), false);
  assert.equal(gmailAudienceAllowed(origin, "other@example.invalid", true, {...pilot,GROW_TRACK_GMAIL_PUBLIC_VERIFIED:"true"}), true);
  assert.equal(gmailAudienceAllowed("http://localhost:3000", "fixture@example.invalid", true, {}),true);
});

test("PKCE plus encrypted expiring state rejects cross-user, tampering, mismatched and expired state", () => {
  const start = beginOAuth(cfg, "user-one", now);
  const url = new URL(start.url);
  const state = url.searchParams.get("state")!;
  const verified = verifyOAuth(cfg, start.cookie, "user-one", state, now)!;
  assert.equal(url.searchParams.get("scope"), GMAIL_SCOPE);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.notEqual(url.searchParams.get("code_challenge"), verified.verifier);
  assert.ok(!start.cookie.includes(verified.verifier));
  assert.equal(verifyOAuth(cfg, start.cookie, "user-two", state, now), null);
  assert.equal(verifyOAuth(cfg, start.cookie, "user-one", "wrong", now), null);
  assert.equal(verifyOAuth(cfg, start.cookie, "user-one", state, now + 600001), null);
  assert.equal(verifyOAuth(cfg, start.cookie.slice(0, -4) + "aaaa", "user-one", state, now), null);
});

test("grant is opaque, user and origin-bound, expires and throttles sync", () => {
  const grant = makeGrant("user-one", "fixture@example.com", "refresh-token-fixture", now);
  const encoded = encodeGrant(cfg, grant);
  assert.ok(!encoded.includes(grant.refreshToken));
  assert.deepEqual(decodeGrant(cfg, encoded, "user-one", now), grant);
  assert.equal(decodeGrant(cfg, encoded, "user-two", now), null);
  assert.equal(decodeGrant({ ...cfg, key: "other-origin-key" }, encoded, "user-one", now), null);
  assert.equal(decodeGrant(cfg, encoded, "user-one", now + 7 * 86400000), null);
  grant.lastAttempt = now;
  assert.equal(syncDue(grant, true, now + 59000), false);
  assert.equal(syncDue(grant, false, now + 14 * 60000), false);
  assert.equal(syncDue(grant, false, now + 15 * 60000), true);
  grant.pageToken = "next";
  assert.equal(syncDue(grant, false, now + 60000), true);
  const counts = addSyncCounts(undefined, { listed: 4, alreadyStored: 1, unreadable: 1, results: [{ disposition: "review" }, { disposition: "duplicate" }, { disposition: "ignored" }] });
  assert.deepEqual(counts, { scanned: 4, imported: 1, duplicate: 2, ignored: 2, lastError: null });
  grant.counters = counts;
  const withCounts = encodeGrant(cfg, grant);
  assert.equal(withCounts.includes("subject"), false);
  assert.deepEqual(decodeGrant(cfg, withCounts, "user-one", now)?.counters, counts);
});

function mock(body: unknown, assertRequest?: (url: string, init: RequestInit | undefined) => void, status = 200): typeof fetch {
  return (async (input: URL | Request | string, init?: RequestInit) => {
    assertRequest?.(String(input), init);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

test("exchange and refresh are server-only and reject broadened scopes", async () => {
  await exchangeCode(cfg, "fixture-code", "fixture-verifier", mock({ access_token: "a", refresh_token: "r", scope: GMAIL_SCOPE }, (url, init) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal((init?.body as URLSearchParams).get("redirect_uri"), cfg.redirectUri);
    assert.equal((init?.body as URLSearchParams).get("code_verifier"), "fixture-verifier");
  }));
  await assert.rejects(exchangeCode(cfg, "c", "v", mock({ access_token: "a", refresh_token: "r", scope: GMAIL_SCOPE + " https://mail.google.com/" })));
  await assert.rejects(refreshAccess(cfg, "r", mock({ error: "invalid_grant" }, undefined, 400)), { reconnect: true });
  await revokeGrant("r", mock({}, (url, init) => {
    assert.equal(url, "https://oauth2.googleapis.com/revoke");
    assert.equal((init?.body as URLSearchParams).get("token"), "r");
  }));
});

test("mail candidates bounded, page token carried, only selected metadata/snippet fetched", async () => {
  const ids = await listRecruitingIds("access", { after: now - 5 * 86400000, before: now, pageToken: "page2" }, mock({ messages: [{ id: "abcd1234" }, { id: "abcd1234" }, { id: "/invalid" }], nextPageToken: "page3" }, (url, init) => {
    const parsed = new URL(url);
    assert.equal(parsed.pathname, "/gmail/v1/users/me/messages");
    assert.equal(parsed.searchParams.get("pageToken"), "page2");
    assert.equal(parsed.searchParams.get("maxResults"), "10");
    assert.match(parsed.searchParams.get("q")!, /after:\d+ before:\d+/);
    assert.match(parsed.searchParams.get("q")!, /subject:assessment/);
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer access");
  }));
  assert.deepEqual(ids, { ids: ["abcd1234"], nextPageToken: "page3" });
  const message = await getRecruitingMessage("access", "abcd1234", now, mock({
    id: "abcd1234",
    threadId: "thread1234",
    internalDate: String(now),
    snippet: "Thank you for applying".repeat(40),
    payload: { headers: [{ name: "From", value: "Recruiter <hr@example.com>" }, { name: "Subject", value: "Application received" }], body: { data: "must not return" } },
  }, (url) => {
    const fields = new URL(url).searchParams.get("fields")!;
    assert.equal(fields, "id,threadId,internalDate,snippet,payload(headers(name,value))");
    assert.ok(!fields.includes("body"));
  }));
  assert.equal(message?.sender, "hr@example.com");
  assert.equal(message?.snippet.length, 400);
  assert.ok(!JSON.stringify(message).includes("must not return"));
});

test("both Gmail sources appear in round reminders", () => {
  const event = { id: "id1", application_id: null, subject: "Round 2 interview", detected_company: "Fixture", classified_stage: "interview", deadline_at: new Date(now + 86400000).toISOString(), created_at: new Date(now).toISOString() };
  for (const source of ["apps_script", "gmail_oauth"]) assert.equal(mailReminders([{ ...event, agent_trace_json: { source } }], now).length, 1);
});

test("older Capgemini recruitment candidate obtains a bounded safe schedule excerpt beyond snippet", async () => {
  const received = now - 45 * 86400000;
  let calls = 0;
  const fake = async (input: URL | Request | string) => {
    const url = new URL(String(input));
    calls += 1;
    assert.equal(url.pathname, "/gmail/v1/users/me/messages/fixture123");
    if (calls === 1) {
      return new Response(JSON.stringify({
        id: "fixture123",
        threadId: "fixtureThread",
        internalDate: String(received),
        snippet: "We are excited to invite you",
        payload: { headers: [{ name: "Subject", value: "Capgemini || Communication Assessment Test" }, { name: "From", value: "notifications@joinsuperset.com" }] },
      }));
    }
    const html = "<p>" + ("Context ".repeat(95)) + "</p><div>Start Date &amp; Time: 2027 January, 6, 04:00 PM IST</div><div>Password: fake-secret-value</div><div>Login ID: fake-user</div>";
    assert.match(url.searchParams.get("fields")!, /body\(data\)/);
    return new Response(JSON.stringify({
      id: "fixture123",
      payload: { parts: [{ mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } }, { mimeType: "application/pdf", filename: "attachment.pdf", body: { data: "never-decode" } }] },
    }));
  };
  const result = await getRecruitingMessage("token", "fixture123", now, fake as typeof fetch);
  assert.equal(calls, 2);
  assert.ok(result);
  assert.ok(result.snippet.length <= 400);
  assert.doesNotMatch(result.snippet, /fake-secret-value|fake-user|never-decode/);
  assert.equal(roundTime(result.subject + "\n" + result.snippet, result.received_at, result.sender), "2027-01-06T10:30:00.000Z");
});
