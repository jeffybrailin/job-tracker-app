import { Suspense } from "react";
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
    </div>
  );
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
