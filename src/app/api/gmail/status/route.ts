import type { NextRequest } from "next/server";
import { gmailContext, privateJson } from "@/lib/mail/gmail-http";
import { emptyCounters } from "@/lib/mail/gmail-oauth";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { cfg, userId, grant, allowed } = await gmailContext(request, false);
  if (!userId) return privateJson({ error: "Sign in required." }, 401);
  let pendingReview: number | null = null;
  try {
    const supabase = await createClient();
    const { count, error } = await supabase.from("email_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("application_id", null)
      .in("agent_trace_json->>source", ["apps_script", "gmail_oauth"]);
    if (!error && typeof count === "number") pendingReview = count;
  } catch {
    pendingReview = null;
  }
  return privateJson({
    configured: !!cfg && allowed,
    restricted: !!cfg && !allowed,
    connected: !!grant,
    email: grant?.email ?? null,
    lastSuccess: grant?.lastSuccess ? new Date(grant.lastSuccess).toISOString() : null,
    redirectUri: allowed ? cfg?.redirectUri ?? null : null,
    counters: grant?.counters ?? emptyCounters(),
    pendingReview,
  });
}
