import { signaturesMatch, signBody } from "./integration-secret.ts";

export const MAIL_INGEST_LIMITS = {
  bodyBytes: 24_000,
  messages: 10,
  timestampSkewSeconds: 300,
  requestsPerHour: 30,
  snippet: 400,
  subject: 180,
  sender: 240,
  receivedAgeDays: 120,
} as const;

const MESSAGE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const TIMESTAMP = /^[0-9]{10}$/;
const INTEGRATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,120}\.[a-z]{2,24}$/;
const KINDS = new Set(["sync", "test", "disconnect"]);
const MESSAGE_KEYS = new Set(["message_id", "thread_id", "received_at", "sender", "subject", "snippet"]);
const BODY_KEYS = new Set(["kind", "messages"]);

export type IngestMessage = {
  message_id: string;
  thread_id?: string;
  received_at: string;
  sender: string;
  subject: string;
  snippet: string;
};

export type ParsedIngest = {
  kind: "sync" | "test" | "disconnect";
  messages: IngestMessage[];
};

type Failure = { ok: false; status: number; error: string };

export function integrationIdOk(value: string) {
  return INTEGRATION_ID.test(value);
}

export function assessIngestAuth(input: {
  timestamp: string;
  nonce: string;
  signature: string;
  rawBody: string;
  secret: string;
  status: "active" | "paused" | "revoked";
  nowMs: number;
  nonceUsed: boolean;
  recentRequests: number;
}): { ok: true } | Failure {
  if (!TIMESTAMP.test(input.timestamp)) {
    return { ok: false, status: 401, error: "The request timestamp is not valid." };
  }
  const skew = Math.abs(Math.floor(input.nowMs / 1000) - Number(input.timestamp));
  if (skew > MAIL_INGEST_LIMITS.timestampSkewSeconds) {
    return { ok: false, status: 401, error: "The request timestamp is outside the allowed window." };
  }
  if (!NONCE.test(input.nonce)) {
    return { ok: false, status: 401, error: "The request nonce is not valid." };
  }
  const expected = signBody(input.secret, input.timestamp, input.nonce, input.rawBody);
  if (!signaturesMatch(expected, input.signature)) {
    return { ok: false, status: 401, error: "The request signature does not match." };
  }
  if (input.nonceUsed) {
    return { ok: false, status: 409, error: "This request was already used." };
  }
  if (input.recentRequests >= MAIL_INGEST_LIMITS.requestsPerHour) {
    return { ok: false, status: 429, error: "Too many mail syncs. Wait and try again." };
  }
  if (input.status === "paused") {
    return { ok: false, status: 403, error: "This integration is paused." };
  }
  if (input.status !== "active") {
    return { ok: false, status: 401, error: "Unknown integration." };
  }
  return { ok: true };
}

export function parseIngestRequest(rawBody: string, nowMs: number): ({ ok: true } & ParsedIngest) | Failure {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, error: "The mail payload must be JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: "The mail payload must be an object." };
  }
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).some((key) => !BODY_KEYS.has(key))) {
    return { ok: false, status: 400, error: "The mail payload has an unsupported field." };
  }
  if (typeof record.kind !== "string" || !KINDS.has(record.kind)) {
    return { ok: false, status: 400, error: "The mail payload kind is not supported." };
  }
  const kind = record.kind as ParsedIngest["kind"];
  if (record.messages === undefined) {
    if (kind === "sync") {
      return { ok: true, kind, messages: [] };
    }
    return { ok: true, kind, messages: [] };
  }
  if (!Array.isArray(record.messages)) {
    return { ok: false, status: 400, error: "Messages must be a list." };
  }
  if (kind !== "sync" && record.messages.length > 0) {
    return { ok: false, status: 400, error: "Only a mailbox sync can include messages." };
  }
  if (record.messages.length > MAIL_INGEST_LIMITS.messages) {
    return { ok: false, status: 400, error: "Send at most 10 messages in one sync." };
  }
  const messages: IngestMessage[] = [];
  const seen = new Set<string>();
  for (const item of record.messages) {
    const message = parseMessage(item, nowMs);
    if (!message.ok) {
      return message;
    }
    if (seen.has(message.message.message_id)) {
      return { ok: false, status: 400, error: "The same message was included twice." };
    }
    seen.add(message.message.message_id);
    messages.push(message.message);
  }
  return { ok: true, kind, messages };
}

function parseMessage(item: unknown, nowMs: number): { ok: true; message: IngestMessage } | Failure {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return { ok: false, status: 400, error: "A message must be an object." };
  }
  const record = item as Record<string, unknown>;
  if (Object.keys(record).some((key) => !MESSAGE_KEYS.has(key))) {
    return { ok: false, status: 400, error: "A message has an unsupported field." };
  }
  if (typeof record.message_id !== "string" || !MESSAGE_ID.test(record.message_id)) {
    return { ok: false, status: 400, error: "A message id is not valid." };
  }
  if (record.thread_id !== undefined && (typeof record.thread_id !== "string" || !MESSAGE_ID.test(record.thread_id))) {
    return { ok: false, status: 400, error: "A thread id is not valid." };
  }
  if (typeof record.received_at !== "string" || !receivedAtOk(record.received_at, nowMs)) {
    return { ok: false, status: 400, error: "A message date is not valid." };
  }
  if (typeof record.sender !== "string" || record.sender.length > MAIL_INGEST_LIMITS.sender) {
    return { ok: false, status: 400, error: "A sender address is not valid." };
  }
  const sender = senderEmail(record.sender);
  if (!sender) {
    return { ok: false, status: 400, error: "A sender address is not valid." };
  }
  if (typeof record.subject !== "string" || record.subject.trim().length > MAIL_INGEST_LIMITS.subject) {
    return { ok: false, status: 400, error: "A subject is too long." };
  }
  if (typeof record.snippet !== "string" || record.snippet.length > MAIL_INGEST_LIMITS.snippet) {
    return { ok: false, status: 400, error: "A snippet is too long." };
  }
  const subject = cleanText(record.subject).slice(0, MAIL_INGEST_LIMITS.subject);
  const snippet = cleanText(record.snippet).slice(0, MAIL_INGEST_LIMITS.snippet);
  if (`${subject} ${snippet}`.trim().length < 8) {
    return { ok: false, status: 400, error: "A message needs a subject or a short snippet." };
  }
  return {
    ok: true,
    message: {
      message_id: record.message_id,
      ...(typeof record.thread_id === "string" ? { thread_id: record.thread_id } : {}),
      received_at: new Date(record.received_at).toISOString(),
      sender,
      subject,
      snippet,
    },
  };
}

function senderEmail(value: string) {
  const trimmed = value.trim();
  const wrapped = trimmed.match(/^[^<>]{0,80}<([^<>\s]+@[^<>\s]+)>$/);
  const email = (wrapped ? wrapped[1] : trimmed).toLowerCase();
  return EMAIL.test(email) ? email : null;
}

function receivedAtOk(value: string, nowMs: number) {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) {
    return false;
  }
  const future = time - nowMs;
  const age = nowMs - time;
  return future <= 5 * 60 * 1000 && age <= MAIL_INGEST_LIMITS.receivedAgeDays * 24 * 60 * 60 * 1000;
}

function cleanText(value: string) {
  return value.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").trim();
}
