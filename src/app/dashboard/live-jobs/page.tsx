import { Suspense } from "react";
import { LiveJobsBoard } from "@/components/live-jobs-board";
import { loadJobs, loadTrackedStatuses, requestTime, requireUser } from "@/lib/dashboard-data";

export default function LiveJobsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading the India feed…</p>}>
      <LiveJobs />
    </Suspense>
  );
}

async function LiveJobs() {
  const { user } = await requireUser();
  const [jobs, tracked] = await Promise.all([loadJobs(), loadTrackedStatuses(user.id)]);
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Live India</p>
      <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[0.98] tracking-tight">
        Openings from the boards, not the ghost pile.
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
        LinkedIn, Naukri, direct career portals, Greenhouse, Lever, and Ashby. Anything older than
        30 days stays out of this list.
      </p>
      <div className="mt-8">
        <LiveJobsBoard
          jobs={jobs}
          now={await requestTime()}
          tracked={Object.fromEntries(tracked)}
        />
      </div>
    </div>
  );
}
