import type { createClient } from "@/lib/supabase/server";
import { mergeRecentMail } from "./recent";

const COLUMNS = "id,application_id,agent_trace_json,subject,sender,raw_snippet,detected_company,detected_role,classified_stage,action_required,deadline_at,confidence_score,created_at";

export async function readRecentMail(db: Awaited<ReturnType<typeof createClient>>, userId: string, limit: number) {
  const query = () => db.from("email_events").select(COLUMNS).eq("user_id", userId);
  const [received, created] = await Promise.all([
    query().order("agent_trace_json->>received_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }).limit(limit),
    query().is("agent_trace_json->>received_at", null)
      .order("created_at", { ascending: false }).limit(limit),
  ]);
  const error = received.error ?? created.error;
  if (error) return { data: null, error };
  return { data: mergeRecentMail(received.data ?? [], created.data ?? [], limit), error: null };
}
