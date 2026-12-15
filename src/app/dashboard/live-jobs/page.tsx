import { Suspense } from "react";
import { LiveJobsBoard } from "@/components/live-jobs-board";
import { PageHeader } from "@/components/page-header";
import { loadDismissedIds, loadProfile, loadTrackedStatuses, requestTime, requireUser, searchJobs } from "@/lib/dashboard-data";
import { defaultCityForCategory, profileHasPreferences, recommendationReasons, type ExploreCategory, type OpportunityFacts, type OpportunityType } from "@/lib/opportunity";
import type { Job } from "@/lib/types/database";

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
  const result =
    category === "for-you" && !guided && !filters.q
      ? { jobs: [], total: 0, page: 1, pageSize: 40 }
      : await searchJobs({ ...filters, q: searchText, page, excludeIds: category === "for-you" ? dismissed : [] });
  const reasons = Object.fromEntries(
    result.jobs.map((job) => [job.id, student ? recommendationReasons(student, toFacts(job), now) : []]),
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Explore"
        description="Stored opportunities from permitted career pages and checked research programs. India is the default for jobs. Research, fellowships, and scholarships show every stored country. A missing deadline is not treated as an open call."
      />
      <div className="mt-6">
        <LiveJobsBoard
          jobs={result.jobs}
          total={result.total}
          page={result.page}
          filters={filters}
          now={now}
          tracked={Object.fromEntries(tracked)}
          reasons={reasons}
          forYouReady={guided || Boolean(filters.q)}
        />
      </div>
    </div>
  );
}

function toFacts(job: Job): OpportunityFacts {
  return {
    title: job.title,
    company: job.company,
    opportunityType: (job.opportunity_type || "job") as OpportunityType,
    country: job.country,
    city: job.city,
    roleCategory: job.role_category,
    experienceBand: job.experience_band,
    skills: job.required_skills,
    researchFields: job.research_fields,
    educationLevel: job.education_level,
    eligibleCountries: job.eligible_countries,
    eligibilityForIndia: job.eligibility_for_india as "stated_open" | "stated_restricted" | "unclear" | null,
    academicYears: null,
    workArrangement: job.work_arrangement,
    remoteEligibility: job.remote_eligibility,
    fundingDetails: job.funding_details,
    applicationDeadline: job.application_deadline,
    listingStatus: job.listing_status as OpportunityFacts["listingStatus"],
    companyType: job.company_type,
    isStale: job.is_stale,
    description: job.description_snippet ?? "",
  };
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}
