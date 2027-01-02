import { receiptLabel, senderDomain } from "@/lib/mail/recruiting";
import { Suspense } from "react";
import Link from "next/link";
import { ApplicationsManager, type ManagedApplication } from "@/components/applications-manager";
import { PageHeader } from "@/components/page-header";
import { needsHistoryReview, needsSubmissionReview } from "@/lib/application-status";
import { requestTime, requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";
import type { ApplicationStatus } from "@/lib/types/database";

export default function TrackerPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading applications…</p>}>
      <Tracker />
    </Suspense>
  );
}

async function Tracker() {
  const [{ user }, now] = await Promise.all([requireUser(), requestTime()]);
  const supabase = await createClient();
  const [{ data, error }, { data: events, error: eventError }] = await Promise.all([
    supabase
      .from("applications")
      .select("id, status, notes, last_updated, manual_company, manual_title, manual_url, jobs ( title, company, city, apply_url, required_documents, availability_state, listing_status, application_deadline )")
      .eq("user_id", user.id)
      .is("removed_at", null)
      .order("last_updated", { ascending: false }),
    supabase
      .from("application_status_events")
      .select("id, application_id, previous_status, new_status, source, created_at, evidence")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500),
  ]);
  if (error || eventError) {
    throw new Error(error?.message ?? eventError?.message ?? "Applications could not be loaded.");
  }

  const grouped = new Map<string, ManagedApplication["history"]>();
  const flags = new Map<string, { source: string; new_status: string | null; evidence: { legacy_marker?: string } | null }[]>();
  for (const event of events ?? []) {
    if (!event.application_id) {
      continue;
    }
    const history = grouped.get(event.application_id) ?? [];
    history.push({
      id: event.id,
      previous: event.previous_status,
      next: event.new_status,
      source: event.source,
      at: event.created_at,
    });
    grouped.set(event.application_id, history);
    const evidence = event.evidence && typeof event.evidence === "object" ? (event.evidence as { legacy_marker?: string }) : null;
    const timeline = flags.get(event.application_id) ?? [];
    timeline.push({ source: event.source, new_status: event.new_status, evidence });
    flags.set(event.application_id, timeline);
  }

  const rows: ManagedApplication[] = (data ?? []).map((row) => {
    const job = firstJob(row.jobs);
    const timeline = flags.get(row.id) ?? [];
    return {
      id: row.id,
      status: row.status as ApplicationStatus,
      company: job?.company || row.manual_company || "Company",
      title: job?.title || row.manual_title || "Role",
      city: job?.city || "",
      applyUrl: job?.apply_url || row.manual_url || null,
      documents: Array.isArray(job?.required_documents) ? job.required_documents.filter((item): item is string => typeof item === "string") : [],
      notes: row.notes ?? "",
      updated: row.last_updated,
      needsReview: needsSubmissionReview(row.status, timeline),
      needsHistoryReview: needsHistoryReview(timeline),
      availability: job?.availability_state ?? null,
      listingStatus: job?.listing_status ?? null,
      deadline: job?.application_deadline ?? null,
      history: grouped.get(row.id) ?? [],
    };
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <PageHeader
        title="Applications"
        description="Saved roles stay saved until you confirm that you submitted an application."
      />
      <ApplicationsManager rows={rows} now={now} />
      <Suspense fallback={null}><DetectedSubmissions /></Suspense>
    </div>
  );
}

async function DetectedSubmissions() {
  const {supabase,user}=await requireUser();
  const {data,error}=await supabase.from("email_events")
    .select("id,subject,sender,raw_snippet,detected_company,detected_role,classified_stage,confidence_score,created_at,agent_trace_json")
    .eq("user_id",user.id).is("application_id",null)
    .in("agent_trace_json->>source",["apps_script","gmail_oauth"])
    .order("agent_trace_json->>received_at",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false}).limit(50);
  if(error||!data?.length)return null;
  const seen=new Set<string>();
  const receipts=data.filter(row=>{
    const company=row.detected_company?.trim()??"";
    const role=row.detected_role?.trim()??"";
    const reference=row.agent_trace_json?.requisition??"";
    const confirmed=row.classified_stage==="applied"&&company&&company!=="Unknown company"&&(row.confidence_score??0)>=80;
    if(!confirmed)return false;
    const key=[company,role||row.subject,reference].join("|").toLowerCase();
    if(seen.has(key))return false;seen.add(key);return true;
  });
  const review=data.filter(row=>!receipts.some(item=>item.id===row.id));
  if(!receipts.length&&!review.length)return null;
  return <>
    {receipts.length>0&&<section className="mt-6 rounded-xl border border-rule bg-card p-4" aria-label="Applications detected from Gmail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">Applications detected from Gmail</h2>
        <Link prefetch={false} href="/dashboard/mail-agents" className="text-sm font-medium text-primary">Email tracking →</Link>
      </div>
      <p className="mt-1 text-sm text-muted">Submission receipts stay visible when the role is not in the email. A receipt is not proof of the current hiring stage.</p>
      <ul className="mt-3 divide-y divide-rule">
        {receipts.map(row=>{
          const role=row.detected_role?.trim();
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0"><p className="font-medium text-ink">{row.detected_company} · {role||"Role not confirmed"}</p><p className="mt-1 text-xs text-muted">{row.agent_trace_json?.requisition?"Ref "+row.agent_trace_json.requisition+" · ":""}{new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeZone:"Asia/Kolkata"}).format(new Date(row.agent_trace_json?.received_at??row.created_at))}</p></div>
            <span className="rounded bg-primary-soft px-2 py-1 text-xs font-medium text-primary">Submission received</span>
          </li>;
        })}
      </ul>
    </section>}
    {review.length>0&&<section className="mt-6 rounded-xl border border-rule bg-card p-4" aria-label="Review queue">
      <h2 className="text-lg font-semibold text-ink">Review queue</h2>
      <p className="mt-1 text-sm text-muted">These messages are not confirmed applications. Nothing here changes an application status.</p>
      <ul className="mt-3 divide-y divide-rule">
        {review.map(row=>{
          const company=receiptLabel(row);
          const known=company&&company!=="Unknown company";
          const role=row.detected_role?.trim();
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0"><p className="font-medium text-ink">{known?company:senderDomain(row.sender)?"From "+senderDomain(row.sender):"Company not confirmed"} · {role||"Role not confirmed"}</p><p className="mt-1 text-xs text-muted">{row.subject}</p></div>
            <span className="rounded bg-surface px-2 py-1 text-xs font-medium text-muted">Needs review</span>
          </li>;
        })}
      </ul>
    </section>}
  </>;
}

function firstJob(
  value:
    | { title: string; company: string; city: string; apply_url: string | null; required_documents?: string[] | null; availability_state?: string | null; listing_status?: string | null; application_deadline?: string | null }
    | { title: string; company: string; city: string; apply_url: string | null; required_documents?: string[] | null; availability_state?: string | null; listing_status?: string | null; application_deadline?: string | null }[]
    | null,
) {
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? value[0] : value;
}
