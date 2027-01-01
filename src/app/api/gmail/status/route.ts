import type { NextRequest } from "next/server";
import { gmailContext, privateJson } from "@/lib/mail/gmail-http";

export async function GET(request:NextRequest) {
  const { cfg, userId, grant } = await gmailContext(request,false);
  if (!userId) return privateJson({error:"Sign in required."},401);
  return privateJson({configured:!!cfg, connected:!!grant, email: grant?.email ?? null,
    lastSuccess: grant?.lastSuccess ? new Date(grant.lastSuccess).toISOString():null,
    redirectUri: cfg?.redirectUri ?? null});
}
