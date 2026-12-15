import { Suspense } from "react";
import { AlertsBoard } from "@/components/alerts-board";
import { OpportunityNotices } from "@/components/opportunity-notices";
import { PageHeader } from "@/components/page-header";
import {
  blankProfile,
  loadJobs,
  loadProfile,
  loadTrackedStatuses,
  requestTime,
  requireUser,
} from "@/lib/dashboard-data";

export default function AlertsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading job alerts…</p>}>
      <Alerts />
    </Suspense>
  );
}

async function Alerts() {
  const { user } = await requireUser();
  const [profile, jobs, tracked] = await Promise.all([
    loadProfile(user.id),
    loadJobs(),
    loadTrackedStatuses(user.id),
  ]);
  const record = profile ?? blankProfile(user.id);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Job alerts"
        description="Choose roles, experience, and cities. New matches are marked when they fit the rule you save."
      />
      <div className="mt-8">
        <OpportunityNotices userId={user.id} />
        <AlertsBoard
          jobs={jobs}
          preferences={record.alert_preferences_json}
          tracked={Object.fromEntries([...tracked].map(([id, row]) => [id, row.status]))}
          now={await requestTime()}
        />
      </div>
    </div>
  );
}
