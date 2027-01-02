import { createClient } from "@/lib/supabase/server";
import { mailReminders } from "@/lib/mail/rounds";

export async function GET() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const now = Date.now();
  const { data, error } = await db.from("email_events")
    .select("id,application_id,subject,detected_company,classified_stage,deadline_at,created_at,agent_trace_json,sender,raw_snippet")
    .eq("user_id", user.id)
    .in("agent_trace_json->>source", ["apps_script","gmail_oauth"])
    .order("agent_trace_json->>received_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(250);
  if (error) return new Response(null, { status: 503 });
  return Response.json(mailReminders(data ?? [], now), { headers: { "Cache-Control": "private, no-store" } });
}
