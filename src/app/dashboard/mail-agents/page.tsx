import { Suspense } from "react";
import { MailConsole } from "@/components/mail-console";
import { PageHeader } from "@/components/page-header";
import { requestTime, requireUser, type MailRow } from "@/lib/dashboard-data";

export default function MailAgentsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening email tracking…</p>}>
      <MailAgents />
    </Suspense>
  );
}

async function MailAgents() {
  const { user, supabase } = await requireUser();
  // Only load the user's recent mail events and existing integration status.
  // No raw mail, legacy webhook token or large dashboard queries sent to this view.
  const [events, integration, now] = await Promise.all([
    supabase.from("email_events")
      .select("id,application_id,agent_trace_json,subject,detected_company,detected_role,classified_stage,action_required,deadline_at,confidence_score,created_at")
      .eq("user_id", user.id).order("created_at",{ascending:false}).limit(50),
    supabase.from("mail_integrations").select("status,last_success_at")
      .eq("user_id",user.id).in("status",["active","paused"]).maybeSingle(),
    requestTime(),
  ]);
  const mail: MailRow[] = (events.data ?? []).map(row=>({
    id:row.id, fromGmail:["apps_script","gmail_oauth"].includes(row.agent_trace_json?.source??""),
    subject:row.subject, company:row.detected_company, role:row.detected_role,
    stage:row.classified_stage, action:row.action_required, deadline:row.deadline_at,
    confidence:row.confidence_score, created_at:row.created_at, applicationId:row.application_id,
  }));
  const background = !integration.error && integration.data &&
    (integration.data.status==="active" || integration.data.status==="paused")
    ? {status:integration.data.status as "active"|"paused",lastSuccess:integration.data.last_success_at as string|null} : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Email tracking" description="Connect Gmail once. Grow Track automatically tracks recruitment emails and updates your matching applications." />
      <div className="mt-6">
        {events.error && <p role="status" className="mb-3 text-sm text-muted">Recruitment updates are temporarily unavailable. The next refresh will try again.</p>}
        <MailConsole events={mail} gmailConfigured={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)} now={now} background={background} />
      </div>
    </div>
  );
}
