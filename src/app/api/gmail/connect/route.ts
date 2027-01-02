import type { NextRequest } from "next/server";
import { gmailContext, privateJson } from "@/lib/mail/gmail-http";
import { beginOAuth, STATE_COOKIE, stateCookieOptions } from "@/lib/mail/gmail-oauth";

export async function POST(request: NextRequest) {
  const { cfg, userId, error, grant, allowed } = await gmailContext(request, true);
  if (error || !cfg || !userId) return error ?? privateJson({ error: "Unavailable" }, 503);
  if (!allowed) return privateJson({ error: "Direct Gmail connection is in a restricted test rollout." }, 403);
  if (grant) return privateJson({ error: "Disconnect your existing Gmail connection first." }, 409);
  const started = beginOAuth(cfg, userId);
  const response = privateJson({ url: started.url });
  response.cookies.set(STATE_COOKIE, started.cookie, stateCookieOptions(cfg));
  return response;
}
