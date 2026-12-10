import { Suspense } from "react";
import { AtsStudio } from "@/components/ats-studio";
import { blankProfile, loadJobs, loadProfile, requireUser } from "@/lib/dashboard-data";

export default function AtsStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening the ATS studio…</p>}>
      <Studio searchParams={searchParams} />
    </Suspense>
  );
}

async function Studio({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const [{ user }, params] = await Promise.all([requireUser(), searchParams]);
  const [profile, jobs] = await Promise.all([loadProfile(user.id), loadJobs()]);
  const record = profile ?? blankProfile(user.id);
  const job = jobs.find((item) => item.id === params.job) ?? null;
  const jd = job
    ? `${job.title} at ${job.company}\n${job.city} · ${job.experience_band} · ${job.role_category}\n\n${job.description_snippet ?? ""}`
    : "";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">ATS studio</p>
      <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[0.98] tracking-tight">
        Score the description. Rewrite only what you can prove.
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
        The left side is your stored resume and GitHub proof. The right side is the match, the missing
        words, and bullets you can paste into a resume or an Overleaf file.
      </p>
      <div className="mt-8">
        <AtsStudio
          jobId={job?.id ?? null}
          company={job?.company ?? ""}
          role={job?.title ?? ""}
          initialJd={jd}
          resume={record.parsed_resume_json}
          github={record.github_data_json}
        />
      </div>
    </div>
  );
}
