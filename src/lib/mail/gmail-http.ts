import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { decodeGrant, gmailConfig, gmailAudienceAllowed, sameOrigin, GRANT_COOKIE, type GmailConfig, type GmailGrant, cookieOptions, encodeGrant } from "./gmail-oauth";

export function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
export async function gmailContext(request: NextRequest, write: boolean) {
  const cfg = gmailConfig(request.nextUrl.origin);
  let userId: string | null = null;
  let allowed = false;
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    userId = user?.id ?? null;
    allowed = gmailAudienceAllowed(request.nextUrl.origin, user?.email, !!user?.email_confirmed_at);
  } catch { /* fail closed */ }
  const error = !userId ? privateJson({ error: "Sign in required." }, 401) :
    !cfg ? privateJson({ error: "Gmail preview is not configured on this address." }, 503) :
    write && !sameOrigin(request.headers.get("origin"), cfg) ? privateJson({ error: "Invalid request origin." }, 403) : null;
  return { cfg, userId, error, allowed, grant: cfg && userId ? decodeGrant(cfg, request.cookies.get(GRANT_COOKIE)?.value, userId) : null };
}
export function attachGrant(response: NextResponse, cfg: GmailConfig, grant: GmailGrant) {
  response.cookies.set(GRANT_COOKIE, encodeGrant(cfg, grant), cookieOptions(cfg, grant.expires));
  return response;
}
export function clearGrant(response: NextResponse, cfg: GmailConfig) {
  response.cookies.set(GRANT_COOKIE, "", cookieOptions(cfg, 0));
  return response;
}
