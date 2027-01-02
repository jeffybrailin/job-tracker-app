import Link from "next/link";
import { Suspense } from "react";
import { ExploreIntro } from "@/components/explore-intro";
import { LiveJobsBoard } from "@/components/live-jobs-board";
import { loadBoardCoverage, loadDismissedIds, loadProfile, loadTrackedStatuses, requestTime, requireUser, searchJobs } from "@/lib/dashboard-data";
import { defaultCityForCategory, EXPLORE_CATEGORIES, jobToFacts, profileHasPreferences, scoreOpportunity, type ExploreCategory } from "@/lib/opportunity";

import { normalizeItFamily, normalizeItLevel, normalizeProvider } from "@/lib/it-discovery";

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
  const requestedCategory = one(params.category);
  const category = (EXPLORE_CATEGORIES.some((item) => item.id === requestedCategory) ? requestedCategory : "it") as ExploreCategory;
  const filters = {
    q: one(params.q),
    city: one(params.city) || defaultCityForCategory(category),
    experience: one(params.experience),
    freshness: one(params.freshness) || "active",
    category,
    sort: one(params.sort) || (String(one(params.freshness) || "").startsWith("discovered") ? "discovered" : "published"),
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
    itFamily: normalizeItFamily(one(params.itFamily)),
    itLevel: normalizeItLevel(one(params.itLevel)),
    provider: normalizeProvider(one(params.provider)),
    paid: one(params.paid) === "yes" ? "yes" : "",
    outside: one(params.outside) === "India" ? "India" : "",
    verified: one(params.verified) === "7d" ? "7d" : "",
    company: one(params.company).slice(0, 80),
    direct: one(params.direct) === "employer" ? "employer" : "",
  };
  const page = Math.max(1, Number(one(params.page)) || 1);
  const { user } = await requireUser();
  const [profile, dismissed, tracked, now, coverage] = await Promise.all([
    loadProfile(user.id),
    loadDismissedIds(user.id),
    loadTrackedStatuses(user.id),
    requestTime(),
    loadBoardCoverage(),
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
  const statuses = Object.fromEntries([...tracked].map(([id, row]) => [id, row.status]));
  const applicationIds = Object.fromEntries([...tracked].map(([id, row]) => [id, row.applicationId]));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <ExploreIntro />
      <nav aria-label="Job search views" className="mt-4 flex flex-wrap items-center gap-2">
        <span aria-current="page" className="rounded-lg bg-primary px-3 py-2 text-sm text-on-primary">Employer jobs</span>
        <Link className="rounded-lg border border-rule bg-card px-3 py-2 text-sm font-medium text-primary hover:bg-surface" href={"/dashboard/portal-jobs?"+new URLSearchParams({q:filters.q,city:["india","all"].includes(filters.city)?"":filters.city,type:category==="internships"||filters.itLevel==="internship"?"internship":"",entry:filters.itLevel==="entry"||filters.experience.startsWith("Fresher")?"yes":""})}>Live job portals ↗</Link>
      </nav>
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Daily discovery shortcuts">
        <Link href="/dashboard/live-jobs?category=all&city=india&availability=confirmed" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-primary">Verified India</Link>
        <Link href="/dashboard/live-jobs?category=all&city=all&availability=confirmed" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-primary">Verified worldwide</Link>
        <Link href="/dashboard/live-jobs?category=all&city=all&availability=confirmed&freshness=discovered24&sort=discovered" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-primary">New in 24 hours</Link>
        <Link href="/dashboard/opportunities?source=LinkedIn" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-primary">LinkedIn selected links</Link>
        <a href={"https://www.linkedin.com/jobs/search/?"+new URLSearchParams({keywords:filters.q,location:filters.city==="india"?"India":filters.city==="all"?"":filters.city,f_TPR:"r86400"})} target="_blank" rel="noopener noreferrer" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-ink">LinkedIn latest ↗</a>
        <a href={"https://www.naukri.com/"+(filters.q?encodeURIComponent(filters.q.trim().toLowerCase().replace(/\s+/g,"-"))+"-jobs":"jobs")+(filters.city==="all"?"":"-in-"+encodeURIComponent(filters.city.toLowerCase().replace(/\s+/g,"-")))} target="_blank" rel="noopener noreferrer" className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-ink">Naukri search ↗</a>
      </div>
      <p className="mt-2 text-xs text-muted">Verified totals, newly stored roles and external links are distinct. LinkedIn and Naukri search results stay on their original sites.</p>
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
      <details className="mt-4 rounded-xl border border-rule bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium text-ink">Job source connections</summary>
        <p className="mt-2 text-muted">Registry health from your catalog. A healthy board does not guarantee every role is still open.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {coverage.map((source) => (
            <div key={source.id} className="rounded-lg border border-rule p-3">
              <p className="font-medium text-ink">{source.label}</p>
              <p className="mt-1 text-xs text-muted">{source.enabled === null || source.healthy === null ? "Health not available" : `${source.healthy} healthy / ${source.enabled} enabled boards`}</p>
              <p className="mt-1 text-xs text-muted">{source.lastSuccess ? `Latest successful sync: ${source.lastSuccess.slice(0, 10)} UTC` : "No successful sync recorded"}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">Youth4work and JobsForce India are available in the Live job portals view using their public MCP search tools. LinkedIn and Naukri have no authorized read feed configured; search on their own sites. Only supported employer boards sync into the verified catalog.</p>
      </details>
      <p className="mt-3 text-sm">
        <Link href="/dashboard/organizations" className="text-primary">Organizations</Link>
      </p>
    </div>
  );
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}
