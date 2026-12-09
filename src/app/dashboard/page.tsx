import Link from "next/link";
import { Suspense } from "react";
import { JobCard } from "@/components/job-card";
import {
  blankProfile,
  loadJobs,
  loadMetrics,
  loadProfile,
  loadTrackedStatuses,
  requestTime,
  requireUser,
} from "@/lib/dashboard-data";
import { jobMatchesPreferences } from "@/lib/jobs";
import { profileReadiness } from "@/lib/profile";

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageFallback label="Opening the desk…" />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const { user } = await requireUser();
  const [profile, jobs, tracked, metrics] = await Promise.all([
    loadProfile(user.id),
    loadJobs(),
    loadTrackedStatuses(user.id),
    loadMetrics(user.id),
  ]);
  const record = profile ?? blankProfile(user.id);
  const readiness = profileReadiness({
    full_name: record.full_name,
    headline: record.headline,
    links: record.links_json,
    github: record.github_data_json,
    resume: record.parsed_resume_json,
  });
  const now = requestTime();
  const featured = jobs.filter((job) => !job.is_stale).slice(0, 4);
  const matches = jobs.filter((job) =>
    jobMatchesPreferences(job, record.alert_preferences_json),
  ).length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
      <div>
        <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Overview</p>
        <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[0.98] tracking-tight">
          One desk for the search.
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
          Fresh India roles, a proof-of-work profile, and a pipeline that records the click
          instead of another spreadsheet tab.
        </p>
      </div>
      <section className="grid border border-rule sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Profile readiness" value={`${readiness.percent}%`} detail={`${readiness.done}/${readiness.total} signals`} />
        <Metric label="Fresh verified roles" value={String(metrics.fresh)} detail="Posted in the last 24 hours" />
        <Metric label="Ghost jobs filtered" value={String(metrics.ghosts)} detail="Older than 30 days" />
        <Metric label="Active pipeline" value={String(metrics.pipeline)} detail="Saved through offer" />
      </section>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
        <section>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="font-display text-3xl tracking-tight">Fresh roles</h2>
            <Link href="/dashboard/alerts" className="text-sm underline decoration-rule underline-offset-4">
              India alerts
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {featured.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                now={now}
                status={tracked.get(job.id) ?? null}
                match={jobMatchesPreferences(job, record.alert_preferences_json)}
              />
            ))}
          </div>
        </section>
        <aside className="border border-rule bg-card p-5">
          <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">India career alerts</p>
          <h2 className="mt-3 font-display text-3xl tracking-tight">
            {matches} new match{matches === 1 ? "" : "es"}
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Filter Bengaluru, Chennai, Hyderabad, Pune, Mumbai, Delhi NCR, Coimbatore, and remote India.
            Stale posts stay out unless you ask for them.
          </p>
          <Link href="/dashboard/alerts" className="mt-6 inline-flex bg-ink px-4 py-2 text-sm text-paper">
            Open the alert desk
          </Link>
        </aside>
      </div>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="border-rule px-4 py-5 sm:border-r sm:last:border-r-0">
      <p className="text-[0.7rem] uppercase tracking-[0.16em] text-muted">{label}</p>
      <p className="mt-3 font-display text-4xl tracking-tight">{value}</p>
      <p className="mt-2 text-xs text-muted">{detail}</p>
    </div>
  );
}

function PageFallback({ label }: { label: string }) {
  return <p className="px-6 py-10 text-sm text-muted">{label}</p>;
}
