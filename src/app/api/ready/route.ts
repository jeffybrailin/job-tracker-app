import { connection, type NextRequest } from "next/server";
import { gmailConfig } from "@/lib/mail/gmail-oauth";
import { supabaseConfigured } from "@/lib/supabase/env";


export async function GET(request: NextRequest) {
  await connection();
  const configured = supabaseConfigured();
  return Response.json({
    service: "grow-track",
    status: configured ? "configured" : "configuration_required",
    // This endpoint does not read private data, verify OAuth, or imply an active job feed.
    checks: { supabase_public_config: configured, gmail_connection_available: !!gmailConfig(request.nextUrl.origin) },
  }, { status: configured ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
