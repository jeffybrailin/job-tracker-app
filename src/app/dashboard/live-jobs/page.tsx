import Link from "next/link";
import { Suspense } from "react";
import { ExploreIntro } from "@/components/explore-intro";
import { LiveJobsBoard } from "@/components/live-jobs-board";
import { loadDismissedIds, loadProfile, loadTrackedStatuses, requestTime, requireUser, searchJobs } from "@/lib/dashboard-data";
import { defaultCityForCategory, jobToFacts, profileHasPreferences, scoreOpportunity, type ExploreCategory } from "@/lib/opportunity";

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
  const category = (one(params.category) || "all") as ExploreCategory;
  const filters = {
    q: one(params.q),
    city: one(params.city) || defaultCityForCategory(category),
    experience: one(params.experience),
    freshness: one(params.freshness) || "active",
    category,
    sort: one(params.sort) || "published",
    country: one(params.country),
    field: one(params.field),
    funding: one(params.funding),
    eligibility: one(params.eligibility),
    degree: one(params.degree),
    duration: one(params.duration),
    stipend: one(params.stipend),
    starts: one(params.starts),
    availability: one(params.availability),
    arrangement: one(params.arrangement),
    deadline: one(params.deadline),
  };
  const page = Math.max(1, Number(one(params.page)) || 1);
  const { user } = await requireUser();
  const [profile, dismissed, tracked, now] = await Promise.all([
    loadProfile(user.id),
    loadDismissedIds(user.id),
    loadTrackedStatuses(user.id),
    requestTime(),
  ]);
  const student = profile?.student_profile_json;
  const guided = student ? profileHasPreferences(student) : false;
  const searchText =
    filters.q ||
    (category === "for-you" && student
      ? student.skills.slice(0, 3).join(" or ") || student.preferredRoles[0] || ""
      : "");
  let result =
    category === "for-you" && !guided && !filters.q
      ? { jobs: [], total: 0, page: 1, pageSize: 40 }
      : await searchJobs({ ...filters, q: searchText, page, excludeIds: category === "for-you" ? dismissed : [] });
  const personalized = category === "for-you" && guided && !filters.q;
  if (personalized && searchText && result.total === 0) {
    // A preference phrase is not a required search term. Preserve explicitly selected filters.
    result = await searchJobs({ ...filters, q: "", page, excludeIds: dismissed });
  }
  const scores = new Map(result.jobs.map((job) => [job.id, student ? scoreOpportunity(student, jobToFacts(job), now) : null]));
  const jobs = personalized && filters.sort === "relevance"
    ? [...result.jobs].sort((a, b) => (scores.get(b.id)?.percent ?? -1) - (scores.get(a.id)?.percent ?? -1))
    : result.jobs;
  const reasons = Object.fromEntries(
    jobs.map((job) => {
      const score = scores.get(job.id);
      if (!score) return [job.id, []];
      const lines = score.percent === null ? score.reasons : [`${score.percent}% overlap with your stated preferences.`, ...score.reasons];
      return [job.id, lines.slice(0, 3)];
    }),
  );
  const storedToday = jobs.filter((job) => {
    const discovered = Date.parse(job.discovered_at || "");
    return !Number.isNaN(discovered) && now - discovered < 24 * 60 * 60 * 1000;
  }).length;
  const statuses = Object.fromEntries([...tracked].map(([id, row]) => [id, row.status]));
  const applicationIds = Object.fromEntries([...tracked].map(([id, row]) => [id, row.applicationId]));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <ExploreIntro storedToday={storedToday} />
      <p className="mt-3 text-sm">
        <Link href="/dashboard/organizations" className="text-primary">Organizations</Link>
      </p>
      <div className="mt-6">
        <LiveJobsBoard
          jobs={jobs}
          total={result.total}
          page={result.page}
          filters={filters}
          now={now}
          tracked={statuses}
          applicationIds={applicationIds}
          reasons={reasons}
          forYouReady={guided || Boolean(filters.q)}
        />
      </div>
    </div>
  );
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}
