import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const limit = 250;
const maxBytes = 3_500_000;
// Explicit columns: never expose credentials, auth tokens or server-only replay receipts.
const collections = [
  ["profiles", "user_id,full_name,headline,links_json,parsed_resume_json,github_data_json,alert_preferences_json,student_profile_json,created_at,updated_at", "user_id"],
  ["applications", "id,user_id,job_id,status,notes,match_score,last_updated,applied_at,removed_at,manual_company,manual_title,manual_url", "id"],
  ["application_status_events", "id,user_id,application_id,previous_status,new_status,source,email_event_id,confidence,evidence,created_at", "id"],
  ["email_events", "id,user_id,application_id,sender,subject,raw_snippet,detected_company,detected_role,classified_stage,action_required,deadline_at,confidence_score,created_at", "id"],
  ["ats_analyses", "id,user_id,job_id,target_company,target_role,jd_text,ats_score,matched_keywords,missing_keywords,tailored_summary,tailored_bullets_json,created_at", "id"],
  ["job_alerts", "id,user_id,job_id,is_read,matched_reason,created_at", "id"],
  ["opportunity_imports", "id,user_id,source_url,pasted_text,title,organization_name,review_status,extracted,created_at", "id"],
  ["opportunity_dismissals", "user_id,job_id,created_at", "job_id"],
  ["opportunity_notices", "id,user_id,job_id,kind,summary,created_at,read_at", "id"],
  ["organization_follows", "user_id,organization_id,created_at", "organization_id"],
  ["mail_integrations", "id,user_id,label,status,last_success_at,last_test_at,created_at,revoked_at", "id"],
] as const;

export async function GET(request: Request) {
  // Disallow browser cross-site initiated downloads; no user ID is accepted as input.
  if (request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "Open the export from Grow Track settings." }, { status: 403, headers });
  if (!supabaseConfigured()) return Response.json({ error: "Account storage is unavailable." }, { status: 503, headers });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401, headers });
  const contents: Record<string, unknown> = {};
  const truncated: string[] = [];
  for (const [table, columns, order] of collections) {
    const { data, error } = await supabase.from(table).select(columns).eq("user_id", user.id).order(order).limit(limit + 1);
    if (error || !data) return Response.json({ error: "An account collection is temporarily unavailable. Try again later." }, { status: 503, headers });
    if (data.length > limit) truncated.push(table);
    const keys = columns.split(",");
    contents[table] = data.slice(0, limit).map((row) => Object.fromEntries(keys.map(key => [key, (row as unknown as Record<string, unknown>)[key]])));
    if (Buffer.byteLength(JSON.stringify(contents)) > maxBytes) return Response.json({ error: "Your export exceeds the download limit. A full export requires operator assistance." }, { status: 413, headers });
  }
  const body = JSON.stringify({ exported_at: new Date().toISOString(), account: { id: user.id, email: user.email }, record_limit_per_collection: limit, truncated_collections: truncated, omitted: ["Authentication tokens", "Integration credentials and replay receipts", "Server-side delivery logs", "Original resume files and Gmail attachments"], records: contents }, null, 2);
  if (Buffer.byteLength(body) > maxBytes) return Response.json({ error: "Your export exceeds the download limit. A full export requires operator assistance." }, { status: 413, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="grow-track-account.json"' } });
}
