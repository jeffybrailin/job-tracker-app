import { Suspense } from "react";
import { AtsStudio } from "@/components/ats-studio";
import { PageHeader } from "@/components/page-header";
import { blankProfile, loadJobById, loadProfile, loadResumeAnalyses, requireUser, searchJobs } from "@/lib/dashboard-data";

export default function AtsStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading resume studio…</p>}>
      <Studio searchParams={searchParams} />
    </Suspense>
  );
}

async function Studio({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const [{ user }, params] = await Promise.all([requireUser(), searchParams]);
  const [profile, catalog, selected, analyses] = await Promise.all([
    loadProfile(user.id),
    searchJobs({ skipCount: true, page: 1, pageSize: 40, city: "all", freshness: "any" }),
    params.job ? loadJobById(params.job) : Promise.resolve(null),
    loadResumeAnalyses(user.id),
  ]);
  const record = profile ?? blankProfile(user.id);
  const jobs = selected && !catalog.jobs.some((item) => item.id === selected.id)
    ? [selected, ...catalog.jobs]
    : catalog.jobs;
  const job = jobs.find((item) => item.id === params.job) ?? null;
  const jd = job
    ? `${job.title} at ${job.company}\n${job.city} · ${job.experience_band} · ${job.role_category}\n\n${job.description_snippet ?? ""}\n${job.required_skills?.length ? "Required skills: " + job.required_skills.join(", ") : ""}`
    : "";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Resume Studio"
        description="Compare your resume with a listed job or a description you paste. The score shows which stated requirements appear in the resume."
      />
      <div className="mt-6">
        <AtsStudio
          jobId={job?.id ?? null}
          company={job?.company ?? ""}
          role={job?.title ?? ""}
          initialJd={jd}
          resume={record.parsed_resume_json}
          github={record.github_data_json}
          jobs={jobs}
          versions={record.student_profile_json.resumeVersions}
          externalJobs={record.student_profile_json.externalJobs}
          analyses={analyses}
          reminders={record.student_profile_json.reminders.filter((item) => item.status === "open").slice(0, 6).map((item) => ({
            title: item.title,
            dueAt: item.dueAt,
            kind: item.kind,
          }))}
        />
      </div>
    </div>
  );
}
