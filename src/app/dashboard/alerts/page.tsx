import { Suspense } from "react";
import { AlertsBoard } from "@/components/alerts-board";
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
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading India roles…</p>}>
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
      <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">India career portal</p>
      <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[0.98] tracking-tight">
        MNC and startup roles, with the ghosts kept out.
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
        Filter by role, years, Indian city, and where the listing came from. Hide anything older
        than 30 days. Save a rule and new matches pick up a badge.
      </p>
      <div className="mt-8">
        <AlertsBoard
          jobs={jobs}
          preferences={record.alert_preferences_json}
          tracked={Object.fromEntries(tracked)}
          now={await requestTime()}
        />
      </div>
    </div>
  );
}
