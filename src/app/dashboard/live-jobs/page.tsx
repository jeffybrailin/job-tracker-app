import { Suspense } from "react";
import { LiveJobsBoard } from "@/components/live-jobs-board";
import { PageHeader } from "@/components/page-header";
import { loadTrackedStatuses, requestTime, requireUser, searchJobs } from "@/lib/dashboard-data";

export default function LiveJobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading jobs…</p>}>
      <LiveJobs searchParams={searchParams} />
    </Suspense>
  );
}

async function LiveJobs({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = {
    q: one(params.q),
    city: one(params.city) || "india",
    experience: one(params.experience),
    freshness: one(params.freshness) || "active",
  };
  const page = Math.max(1, Number(one(params.page)) || 1);
  const { user } = await requireUser();
  const [result, tracked, now] = await Promise.all([
    searchJobs({ ...filters, page }),
    loadTrackedStatuses(user.id),
    requestTime(),
  ]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Find jobs"
        description="Roles already stored from company career pages. India and remote India are the default. This is the current catalog, not a promise of new jobs every day."
      />
      <div className="mt-6">
        <LiveJobsBoard
          jobs={result.jobs}
          total={result.total}
          page={result.page}
          filters={filters}
          now={now}
          tracked={Object.fromEntries(tracked)}
        />
      </div>
    </div>
  );
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}
