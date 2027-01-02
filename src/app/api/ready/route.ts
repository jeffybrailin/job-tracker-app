import { connection, type NextRequest } from "next/server";
import { gmailConfig } from "@/lib/mail/gmail-oauth";
import { supabaseConfigured } from "@/lib/supabase/env";


export async function GET(request: NextRequest) {
  await connection();
  const configured = supabaseConfigured();
  const gmailConfigured = !!gmailConfig(request.nextUrl.origin);
  return Response.json({
    service: "grow-track",
    status: configured ? "configured" : "configuration_required",
    // This endpoint does not read private data, verify OAuth, or imply an active job feed.
    checks: { supabase_public_config: configured, gmail_connection_available: gmailConfigured && process.env.GROW_TRACK_GMAIL_PUBLIC_VERIFIED === "true", gmail_restricted_testing_configured: gmailConfigured && !!process.env.GROW_TRACK_GMAIL_TEST_EMAILS?.trim() },
  }, { status: configured ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
