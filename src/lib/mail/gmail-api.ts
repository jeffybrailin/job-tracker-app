import { GMAIL_SCOPE, type GmailConfig } from "./gmail-oauth.ts";
import { safeRecruitingExcerpt } from "./schedule-excerpt.ts";
import { MAIL_INGEST_LIMITS, parseIngestRequest, type IngestMessage } from "./ingest-auth.ts";

type Fetcher = typeof fetch;
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BATCH = 10;

export class GmailApiError extends Error {
  readonly reconnect: boolean;
  constructor(reconnect = false) {
    super("Gmail request failed");
    this.reconnect = reconnect;
  }
}
async function tokenRequest(cfg: GmailConfig, params: Record<string, string>, http: Fetcher) {
  const res = await http(GOOGLE_TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      ...params,
    }),
    signal: AbortSignal.timeout(7000),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || typeof data?.access_token !== "string") throw new GmailApiError(data?.error === "invalid_grant");
  if (data.scope && (typeof data.scope !== "string" || data.scope.trim() !== GMAIL_SCOPE)) throw new GmailApiError(true);
  return data as { access_token: string; refresh_token?: string; scope?: string };
}

export async function exchangeCode(cfg: GmailConfig, code: string, verifier: string, http: Fetcher = fetch) {
  const data = await tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri, code_verifier: verifier }, http);
  if (data.scope !== GMAIL_SCOPE || typeof data.refresh_token !== "string" || !data.refresh_token) throw new GmailApiError(true);
  return data as { access_token: string; refresh_token: string; scope: string };
}
export async function refreshAccess(cfg: GmailConfig, refreshToken: string, http: Fetcher = fetch) {
  return tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, http);
}
export async function revokeGrant(refreshToken: string, http: Fetcher = fetch) {
  const res = await http("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    body: new URLSearchParams({ token: refreshToken }),
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body?.error !== "invalid_token") throw new GmailApiError();
  }
}

async function gmailGet(path: string, token: string, params: URLSearchParams, http: Fetcher, maxBytes = 0) {
  const res = await http(GMAIL_API + path + "?" + params.toString(), {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new GmailApiError(res.status === 401);
  if (!maxBytes) return res.json();
  if (Number(res.headers.get("content-length") || 0) > maxBytes) throw new GmailApiError();
  const reader = res.body?.getReader();
  if (!reader) throw new GmailApiError();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw new GmailApiError();
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function fetchMailboxEmail(token: string, http: Fetcher = fetch) {
  const data = await gmailGet("/profile", token, new URLSearchParams({ fields: "emailAddress" }), http);
  if (typeof data.emailAddress !== "string" || !EMAIL.test(data.emailAddress) || data.emailAddress.length > 254) throw new GmailApiError();
  return data.emailAddress;
}

// Recruitment search only. Scheduling messages may use a bounded text excerpt.
// Attachment downloads are never requested.
export const GMAIL_SEARCH = '-in:spam -in:trash -in:sent -in:drafts {subject:assessment subject:interview subject:aptitude subject:round subject:placement subject:"job application" subject:"application submitted" subject:"application status" subject:"application: next steps" subject:"group discussion" subject:"coding test" subject:shortlisted subject:ibm subject:capgemini subject:tcs subject:infosys subject:zoho subject:accenture subject:cognizant subject:hackerrank subject:hackerearth subject:shl subject:superset "application confirmation" "application received" "thank you for applying" "received your application" "coding challenge" "assessment link" "technical round" "offer letter" "application was unsuccessful" "regret to inform" "not moving forward" "campus placement"}';

export async function listRecruitingIds(token: string, range: { after: number; before: number; pageToken?: string }, http: Fetcher = fetch) {
  const params = new URLSearchParams({
    q: GMAIL_SEARCH + " after:" + Math.floor(range.after / 1000) + " before:" + Math.ceil(range.before / 1000),
    maxResults: String(BATCH),
    fields: "messages(id,threadId),nextPageToken",
  });
  if (range.pageToken) params.set("pageToken", range.pageToken);
  const data = await gmailGet("/messages", token, params, http);
  const ids = Array.isArray(data.messages) ? [...new Set<string>(data.messages.flatMap((m: { id?: string }) =>
    typeof m.id === "string" && ID.test(m.id) ? [m.id] : []))].slice(0, BATCH) : [];
  return { ids, nextPageToken: typeof data.nextPageToken === "string" && data.nextPageToken.length <= 600 ? data.nextPageToken : undefined };
}

export async function getRecruitingMessage(token: string, id: string, now = Date.now(), http: Fetcher = fetch): Promise<IngestMessage | null> {
  if (!ID.test(id)) return null;
  const data = await gmailGet("/messages/" + encodeURIComponent(id), token, new URLSearchParams({
    format: "full",
    fields: "id,threadId,internalDate,snippet,payload(headers(name,value))",
  }), http);
  if (data.id !== id) throw new GmailApiError();
  const headers: { name?: string; value?: string }[] = Array.isArray(data.payload?.headers) ? data.payload.headers : [];
  const header = (name: string) => headers.find((h) => h.name?.toLowerCase() === name)?.value ?? "";
  const time = Number(data.internalDate);
  if (!Number.isFinite(time) || time < now - MAIL_INGEST_LIMITS.receivedAgeDays * 86400000 || time > now + 300000) return null;
  const subject = header("subject").slice(0, MAIL_INGEST_LIMITS.subject);
  let snippet = safeRecruitingExcerpt(typeof data.snippet === "string" ? data.snippet : "");
  if (/\b(?:assessment|interview|placement|round|aptitude|coding test|written test|group discussion|shortlisted|deadline)\b/i.test(subject + " " + snippet)) {
    try {
      const full = await gmailGet("/messages/" + encodeURIComponent(id), token, new URLSearchParams({
        format: "full",
        fields: "id,payload(mimeType,filename,body(data),parts(mimeType,filename,body(data),parts(mimeType,filename,body(data),parts(mimeType,filename,body(data)))))",
      }), http, 512_000);
      if (full.id !== id) throw new GmailApiError();
      const text = extractMessageText(full.payload);
      if (text) snippet = safeRecruitingExcerpt(text);
    } catch (e) {
      if (e instanceof GmailApiError && e.reconnect) throw e;
      // A provider excerpt can still be stored. Truncated dates are not appointments.
      const marker = " [Schedule details incomplete; check email]";
      snippet = snippet.slice(0, 400 - marker.length) + marker;
    }
  }
  const message = {
    message_id: id,
    ...(typeof data.threadId === "string" && ID.test(data.threadId) ? { thread_id: data.threadId } : {}),
    received_at: new Date(time).toISOString(),
    sender: header("from").slice(0, 240),
    subject,
    snippet,
  };
  const parsed = parseIngestRequest(JSON.stringify({ kind: "sync", messages: [message] }), now);
  return parsed.ok ? parsed.messages[0] ?? null : null;
}

type ReadablePart = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: ReadablePart[] };
function extractMessageText(part: ReadablePart | undefined): string {
  if (!part || part.filename || part.mimeType === "message/rfc822") return "";
  const plain: string[] = [];
  const html: string[] = [];
  function scan(p: ReadablePart, depth: number) {
    if (depth > 4 || p.filename || p.mimeType === "message/rfc822") return;
    if (typeof p.body?.data === "string" && p.body.data.length <= 350_000) {
      if (p.mimeType === "text/plain") plain.push(Buffer.from(p.body.data, "base64url").toString("utf8"));
      if (p.mimeType === "text/html") html.push(Buffer.from(p.body.data, "base64url").toString("utf8"));
    }
    for (const child of p.parts ?? []) scan(child, depth + 1);
  }
  scan(part, 0);
  return (plain.length ? plain : html).join("\n");
}
