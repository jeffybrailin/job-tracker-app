import { NextResponse, type NextRequest } from "next/server";
import { gmailContext, attachGrant } from "@/lib/mail/gmail-http";
import { exchangeCode, fetchMailboxEmail, revokeGrant } from "@/lib/mail/gmail-api";
import { cookieOptions, makeGrant, STATE_COOKIE, verifyOAuth } from "@/lib/mail/gmail-oauth";

export async function GET(request: NextRequest) {
  const { cfg, userId, grant, allowed } = await gmailContext(request, false);
  const redirect = (notice: string) => {
    const response = NextResponse.redirect(new URL("/dashboard/mail-agents?gmail=" + notice, request.nextUrl.origin), 303);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    if (cfg) response.cookies.set(STATE_COOKIE, "", cookieOptions(cfg, 0));
    return response;
  };
  if (!cfg || !userId || grant || !allowed) return redirect("failed");
  const state = verifyOAuth(cfg, request.cookies.get(STATE_COOKIE)?.value, userId, request.nextUrl.searchParams.get("state") ?? "");
  if (!state) return redirect("expired");
  if (request.nextUrl.searchParams.has("error")) return redirect("denied");
  const code = request.nextUrl.searchParams.get("code");
  if (!code || code.length > 2048) return redirect("failed");
  let refreshToken: string | undefined;
  try {
    const tokens = await exchangeCode(cfg, code, state.verifier);
    refreshToken = tokens.refresh_token;
    const email = await fetchMailboxEmail(tokens.access_token);
    return attachGrant(redirect("connected"), cfg, makeGrant(userId, email, refreshToken));
  } catch {
    if (refreshToken) await revokeGrant(refreshToken).catch(() => { /* Grant was not stored. */ });
    return redirect("failed");
  }
}
