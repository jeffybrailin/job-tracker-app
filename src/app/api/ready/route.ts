import { connection } from "next/server";
import { supabaseConfigured } from "@/lib/supabase/env";


export async function GET() {
  await connection();
  const configured = supabaseConfigured();
  return Response.json({
    service: "grow-track",
    status: configured ? "configured" : "configuration_required",
    // This endpoint does not read private data, verify OAuth, or imply an active job feed.
    checks: { supabase_public_config: configured, gmail_connection_available: false },
  }, { status: configured ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
