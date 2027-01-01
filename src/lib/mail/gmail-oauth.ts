import { createHash, randomBytes } from "node:crypto";
import { openSecret, sealSecret, signaturesMatch } from "./integration-secret.ts";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const CALLBACK_PATH = "/api/gmail/callback";
export const STATE_COOKIE = "gt_gmail_state";
export const GRANT_COOKIE = "gt_gmail_grant";
export const AUTO_SYNC_MS = 15 * 60 * 1000;
export const MANUAL_SYNC_MS = 60 * 1000;
export const GMAIL_SCAN_VERSION = 2;
const STATE_MS = 10 * 60 * 1000;
const GRANT_MS = 7 * 24 * 60 * 60 * 1000;

export type GmailConfig = { clientId: string; clientSecret: string; redirectUri: string; origin: string; key: string };
type OAuthState = { userId: string; state: string; verifier: string; redirectUri: string; expires: number };
export type GmailGrant = { userId: string; email: string; refreshToken: string; expires: number; lastAttempt: number; lastSuccess: number; pageToken?: string; scanAfter?: number; scanBefore?: number; scanWatermark?: number; scanVersion?: number };

export function gmailConfig(origin: string, env: NodeJS.ProcessEnv = process.env): GmailConfig | null {
  // Preview credentials must never silently enable this unverified restricted-scope integration in production.
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "preview") return null;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  let redirectUri: string;
  if (env.GMAIL_OAUTH_REDIRECT_URI) {
    redirectUri = env.GMAIL_OAUTH_REDIRECT_URI;
  } else {
    const hosts = [env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter(Boolean).map(host => "https://" + host);
    if (env.VERCEL_ENV !== "preview" || !hosts.includes(origin)) return null;
    redirectUri = origin + CALLBACK_PATH;
  }
  try {
    const url = new URL(redirectUri);
    if (url.origin !== origin || url.pathname !== CALLBACK_PATH || url.search || url.hash || url.username || url.password) return null;
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && !env.VERCEL_ENV)) return null;
  } catch { return null; }
  return {clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri, origin,
    key: createHash("sha256").update("grow-track-gmail-preview-v1\0" + env.SUPABASE_SERVICE_ROLE_KEY + "\0" + env.GOOGLE_CLIENT_SECRET + "\0" + origin).digest("hex")};
}

export function sameOrigin(originHeader: string | null, config: GmailConfig) {
  return originHeader === config.origin;
}

function pack(value: unknown, key: string, kind: string) {
  return sealSecret(JSON.stringify(value), key + ":" + kind);
}
function unpack(value: string | undefined, key: string, kind: string): unknown {
  if (!value || value.length > 3800) return null;
  try { return JSON.parse(openSecret(value, key + ":" + kind) ?? "null"); } catch { return null; }
}
function token() { return randomBytes(32).toString("base64url"); }

export function beginOAuth(cfg: GmailConfig, userId: string, now = Date.now()) {
  const state: OAuthState = { userId, state: token(), verifier: token(), redirectUri: cfg.redirectUri, expires: now + STATE_MS };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: "code",
    scope: GMAIL_SCOPE, access_type: "offline", prompt: "consent select_account",
    state: state.state, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(state.verifier).digest("base64url"),
    include_granted_scopes: "false"
  }).toString();
  return { url: url.toString(), cookie: pack(state, cfg.key, "state") };
}

export function verifyOAuth(cfg: GmailConfig, encoded: string | undefined, userId: string, returned: string, now = Date.now()): OAuthState | null {
  const s = unpack(encoded, cfg.key, "state") as OAuthState | null;
  if (!s || s.userId !== userId || s.redirectUri !== cfg.redirectUri || !(s.expires > now) ||
      typeof s.verifier !== "string" || typeof s.state !== "string" || !returned || !signaturesMatch(s.state, returned)) return null;
  return s;
}

export function makeGrant(userId: string, email: string, refreshToken: string, now = Date.now()): GmailGrant {
  return { userId, email, refreshToken, expires: now + GRANT_MS, lastAttempt: 0, lastSuccess: 0 };
}
export function encodeGrant(cfg: GmailConfig, grant: GmailGrant) {
  const sealed = pack(grant, cfg.key, "grant");
  if (sealed.length > 3800) throw new Error("Grant exceeds cookie limit");
  return sealed;
}
export function decodeGrant(cfg: GmailConfig, encoded: string | undefined, userId: string, now = Date.now()): GmailGrant | null {
  const g = unpack(encoded, cfg.key, "grant") as GmailGrant | null;
  return g && g.userId === userId && g.expires > now && typeof g.refreshToken === "string" && g.refreshToken.length > 0 &&
    typeof g.email === "string" && Number.isFinite(g.lastAttempt) && Number.isFinite(g.lastSuccess) ? g : null;
}
export function syncDue(grant: GmailGrant, manual: boolean, now = Date.now()) {
  return now - grant.lastAttempt >= (manual || grant.pageToken ? MANUAL_SYNC_MS : AUTO_SYNC_MS);
}
export function cookieOptions(cfg: GmailConfig, expires: number) {
  return { httpOnly: true, secure: cfg.origin.startsWith("https:"), sameSite: "lax" as const, path: "/api/gmail", expires: new Date(expires) };
}
export function stateCookieOptions(cfg: GmailConfig, now = Date.now()) {
  return cookieOptions(cfg, now + STATE_MS);
}
