import { mailTiming } from "@/lib/mail/rounds";
import { receiptLabel, senderDomain } from "@/lib/mail/recruiting";
import { storedRejection } from "@/lib/mail/schedule-excerpt";
import { backgroundSyncFreshness } from "@/lib/mail/sync-health";
import { Suspense } from "react";
import Link from "next/link";
import { GmailConnection } from "@/components/gmail-connection";
import { MailConsole } from "@/components/mail-console";
import { MailRefresh } from "@/components/mail-refresh";
import { PageHeader } from "@/components/page-header";
import { requestTime, requireUser, type MailRow } from "@/lib/dashboard-data";

// Render the title and meaningful placeholders immediately. The authenticated
// queries below stream independently; neither waits for a jobs count, ATS scores,
// history, or other unrelated dashboard data.
export default function MailAgentsPage() {
  return <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
    <PageHeader title="Email tracking" description="Recruitment emails and matching applications are tracked automatically." />
    <div className="mt-6 space-y-5">
      <Suspense fallback={<p role="status" className="text-sm text-muted">Loading application counts…</p>}>
        <ApplicationCounts />
      </Suspense>
      <GmailConnection configuredHint={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)} />
      <Suspense fallback={<ConnectionSkeleton/>}><ConnectionStatus/></Suspense>
      <Suspense fallback={<EventsSkeleton/>}><RecentMail/></Suspense>
    </div>
  </div>;
}

async function ConnectionStatus() {
  const {supabase,user}=await requireUser();
  const {data,error}=await supabase.from("mail_integrations").select("status,last_success_at").eq("user_id",user.id).in("status",["active","paused"]).maybeSingle();
  const active=!error&&data?.status==="active";
  const now=await requestTime();
  const freshness=backgroundSyncFreshness(data?.last_success_at,now);
  return <section className="rounded-[10px] border border-rule bg-card p-5" aria-label="Gmail tracking status">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold text-ink">Gmail</h2>
      <span className="text-xs font-medium text-muted">{error?"Status unavailable":active&&data.last_success_at?(freshness==="stale"?"Sync needs attention":"Background sync configured"):data?.status==="paused"?"Background sync paused":"Not connected"}</span>
    </div>
    {error?<p className="mt-2 text-sm text-muted">Connection status is temporarily unavailable.</p>:
      active&&data.last_success_at?<p className="mt-2 text-sm text-muted">Last successful background sync: {new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(data.last_success_at))} IST.{freshness==="stale"&&<span className="mt-1 block text-warn">No successful sync in the last 45 minutes. Check your Apps Script trigger and use the latest script; new recruiting mail may be missing.</span>}</p>:
      active?<p className="mt-2 text-sm text-muted">Background credential is active. Waiting for the first confirmed mailbox sync.</p>:
      <p className="mt-2 text-sm text-muted">Background email tracking is available in Settings. Direct Gmail is optional, read-only, and separate from Apps Script.</p>}
    <Link prefetch={false} href="/dashboard/settings#background-tracking" className="mt-3 inline-block text-sm font-medium text-primary">Manage background tracking →</Link>
    <MailRefresh active={active}/>
  </section>;
}

async function RecentMail() {
  const {supabase,user}=await requireUser();
  const [{data,error},now]=await Promise.all([
    supabase.from("email_events")
      .select("id,application_id,agent_trace_json,subject,sender,raw_snippet,detected_company,detected_role,classified_stage,action_required,deadline_at,confidence_score,created_at")
      .eq("user_id",user.id).order("created_at",{ascending:false}).limit(50),
    requestTime(),
  ]);
  if(error)return <section role="status" className="rounded-[10px] border border-rule bg-card p-5 text-sm text-muted">Recruitment updates are temporarily unavailable. Please refresh shortly.</section>;
  const events=(data??[]).map(row=>{
    const timing=mailTiming(row);
    return { timing,
    id:row.id,fromGmail:["apps_script","gmail_oauth"].includes(row.agent_trace_json?.source??""),
    subject:row.subject,company:receiptLabel(row),senderHost:senderDomain(row.sender),role:row.detected_role,stage:storedRejection(row)?"rejected":row.classified_stage,
    action:storedRejection(row)?"No reply required.":row.action_required,deadline:timing.due,confidence:row.confidence_score,created_at:row.agent_trace_json?.received_at??row.created_at,applicationId:row.application_id,
    } satisfies MailRow & { timing: ReturnType<typeof mailTiming>; senderHost:string };
  });
  events.sort((a,b)=>b.created_at.localeCompare(a.created_at));
  return <MailConsole events={events} now={now}/>;
}
function ConnectionSkeleton() {
  return <section aria-busy="true" className="rounded-[10px] border border-rule bg-card p-5">
    <h2 className="text-lg font-semibold text-ink">Gmail</h2>
    <div className="mt-3 h-4 w-48 max-w-full rounded bg-surface motion-safe:animate-pulse"/>
    <span className="sr-only" role="status">Checking Gmail tracking status</span>
  </section>;
}
function EventsSkeleton() {
  return <div aria-busy="true" className="space-y-5">
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {["Recent updates","Applications linked","Upcoming deadlines","Needs review"].map(label=><div key={label} className="rounded-[10px] border border-rule bg-card px-4 py-3">
        <p className="text-[13px] text-muted">{label}</p>
        <div className="mt-2 h-6 w-12 rounded bg-surface motion-safe:animate-pulse"/>
      </div>)}
    </section>
    <section className="rounded-[10px] border border-rule bg-card p-5"><p className="text-lg font-semibold text-ink">Recruitment updates</p>
      <div className="mt-3 h-4 w-2/3 rounded bg-surface motion-safe:animate-pulse"/>
      <span className="sr-only" role="status">Loading recruitment updates</span>
    </section>
  </div>;
}

async function ApplicationCounts() {
  const { supabase, user } = await requireUser();
  const groups = [
    { label: "Selected", statuses: ["offer"] },
    { label: "Ongoing", statuses: ["applied", "assessment", "interview"] },
    { label: "Rejected", statuses: ["rejected"] },
  ] as const;
  const counts = await Promise.all(groups.map(async ({ statuses }) => {
    const { count, error } = await supabase.from("applications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id).in("status", [...statuses]);
    return error ? null : count;
  }));
  return <section aria-label="Application outcomes" className="rounded-[10px] border border-rule bg-card p-4 sm:p-5">
    <Link href="/dashboard/tracker" className="font-semibold text-ink hover:underline">All applications →</Link>
    <dl className="mt-4 grid grid-cols-3 divide-x divide-rule">
      {groups.map(({ label }, index) => <div key={label} className="text-center">
        <dt className="text-xs font-medium text-muted sm:text-sm">{label}</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums text-ink">{counts[index] ?? "—"}</dd>
      </div>)}
    </dl>
    <p className="mt-3 text-xs leading-5 text-muted">Selected includes offers. Ongoing includes submitted applications, assessments and interviews.</p>
    {counts.includes(null) && <p role="status" className="text-xs text-muted">Some counts are unavailable.</p>}
  </section>;
}
