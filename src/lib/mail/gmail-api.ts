import { GMAIL_SCOPE, type GmailConfig } from "./gmail-oauth.ts";
import { MAIL_INGEST_LIMITS, parseIngestRequest, type IngestMessage } from "./ingest-auth.ts";

type Fetcher = typeof fetch;
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BATCH = 10;

export class GmailApiError extends Error {
  readonly reconnect: boolean;
  constructor(reconnect = false) { super("Gmail request failed"); this.reconnect = reconnect; }
}
async function tokenRequest(cfg: GmailConfig, params: Record<string,string>, http: Fetcher) {
  const res = await http(GOOGLE_TOKEN, { method: "POST", body: new URLSearchParams({
    client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params
  }), signal: AbortSignal.timeout(7000), cache: "no-store" });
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
    method: "POST", body: new URLSearchParams({ token: refreshToken }), cache: "no-store", signal: AbortSignal.timeout(7000)
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (body?.error !== "invalid_token") throw new GmailApiError();
  }
}

async function gmailGet(path: string, token: string, params: URLSearchParams, http: Fetcher) {
  const res = await http(GMAIL_API + path + "?" + params.toString(), {
    headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(7000)
  });
  if (!res.ok) throw new GmailApiError(res.status === 401);
  return res.json();
}

export async function fetchMailboxEmail(token: string, http: Fetcher = fetch) {
  const data = await gmailGet("/profile", token, new URLSearchParams({ fields: "emailAddress" }), http);
  if (typeof data.emailAddress !== "string" || !EMAIL.test(data.emailAddress) || data.emailAddress.length > 254) throw new GmailApiError();
  return data.emailAddress;
}

// The Gmail API searches on the provider. We never request attachments, a full body,
// unrelated folders, or unrestricted mail listing. The classifier runs locally.
export const GMAIL_SEARCH = '-in:spam -in:trash -in:sent -in:drafts {"application confirmation" "application received" "thank you for applying" "received your application" "online assessment" "coding challenge" "assessment link" "technical round" "interview invitation" "job interview" "interview scheduled" "interview rescheduled" "offer letter" "application was unsuccessful" "regret to inform" "not moving forward" "recruitment" "campus placement"}';

export async function listRecruitingIds(token: string, range: {after:number;before:number;pageToken?:string}, http: Fetcher = fetch) {
  const params = new URLSearchParams({
    q: GMAIL_SEARCH + " after:" + Math.floor(range.after/1000) + " before:" + Math.ceil(range.before/1000),
    maxResults: String(BATCH), fields: "messages(id,threadId),nextPageToken"
  });
  if (range.pageToken) params.set("pageToken",range.pageToken);
  const data = await gmailGet("/messages", token, params, http);
  const ids = Array.isArray(data.messages) ? [...new Set<string>(data.messages.flatMap((m: {id?: string}) =>
    typeof m.id === "string" && ID.test(m.id) ? [m.id] : []))].slice(0,BATCH) : [];
  return { ids, nextPageToken: typeof data.nextPageToken === "string" && data.nextPageToken.length <= 600 ? data.nextPageToken : undefined };
}

export async function getRecruitingMessage(token: string, id: string, now = Date.now(), http: Fetcher = fetch): Promise<IngestMessage | null> {
  if (!ID.test(id)) return null;
  const data = await gmailGet("/messages/" + encodeURIComponent(id), token, new URLSearchParams({
    format: "full", fields: "id,threadId,internalDate,snippet,payload(headers(name,value))"
  }), http);
  if (data.id !== id) throw new GmailApiError();
  const headers: { name?: string; value?: string }[] = Array.isArray(data.payload?.headers) ? data.payload.headers : [];
  const header = (name: string) => headers.find(h => h.name?.toLowerCase() === name)?.value ?? "";
  const time = Number(data.internalDate);
  if (!Number.isFinite(time) || time < now - 30 * 86400000 || time > now + 300000) return null;
  const message = { message_id: id, ...(typeof data.threadId === "string" && ID.test(data.threadId) ? {thread_id:data.threadId} : {}),
    received_at: new Date(time).toISOString(), sender: header("from").slice(0,240),
    subject: header("subject").slice(0,MAIL_INGEST_LIMITS.subject), snippet: typeof data.snippet === "string" ? data.snippet.slice(0,MAIL_INGEST_LIMITS.snippet) : "" };
  const parsed = parseIngestRequest(JSON.stringify({kind:"sync",messages:[message]}), now);
  return parsed.ok ? parsed.messages[0] ?? null : null;
}
