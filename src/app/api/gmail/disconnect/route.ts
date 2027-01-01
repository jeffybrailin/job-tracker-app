import type { NextRequest } from "next/server";
import { gmailContext, privateJson, clearGrant } from "@/lib/mail/gmail-http";
import { revokeGrant } from "@/lib/mail/gmail-api";

export async function POST(request: NextRequest) {
  const { cfg, error, grant } = await gmailContext(request, true);
  if (error || !cfg) return error ?? privateJson({ error: "Unavailable" }, 503);
  let revoked = false;
  if (grant) {
    try {
      await revokeGrant(grant.refreshToken);
      revoked = true;
    } catch { /* The local grant is still removed. */ }
  }
  return clearGrant(privateJson({
    connected: false,
    revoked,
    warning: grant && !revoked ? "Disconnected here. Remove Grow Track access in Google Account security to finish revocation." : null,
  }), cfg);
}
