import { TrackButtons } from "@/components/track-buttons";
import { postedLabel } from "@/lib/jobs";
import type { ApplicationStatus, Job } from "@/lib/types/database";

export function JobCard({
  job,
  status,
  match,
  now,
}: {
  job: Job;
  status: ApplicationStatus | null;
  match?: boolean;
  now: number;
}) {
  return (
    <article className="flex h-full flex-col border border-rule bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="border border-rule px-2 py-0.5 text-[0.65rem] uppercase tracking-[0.14em] text-muted">
          {job.freshness_status}
        </span>
        {match ? (
          <span className="border border-ink px-2 py-0.5 text-[0.65rem] uppercase tracking-[0.14em] text-ink">
            New alert match
          </span>
        ) : null}
        {job.is_stale ? (
          <span className="border border-accent px-2 py-0.5 text-[0.65rem] uppercase tracking-[0.14em] text-accent">
            Ghost
          </span>
        ) : null}
      </div>
      <h3 className="mt-4 font-display text-2xl leading-tight tracking-tight text-ink">
        {job.title}
      </h3>
      <p className="mt-1 text-sm text-ink">
        {job.company}
        <span className="text-muted"> · {job.city}</span>
      </p>
      <p className="mt-3 text-sm leading-6 text-muted">{job.description_snippet}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs text-muted">
        <div>
          <dt className="uppercase tracking-[0.14em]">Experience</dt>
          <dd className="mt-1 text-ink">{job.experience_band}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-[0.14em]">Role</dt>
          <dd className="mt-1 text-ink">{job.role_category}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-[0.14em]">Source</dt>
          <dd className="mt-1 text-ink">{job.source_portal}</dd>
        </div>
        <div>
          <dt className="uppercase tracking-[0.14em]">Company</dt>
          <dd className="mt-1 text-ink">{job.company_type}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-muted">{postedLabel(job.posted_at, now)}</p>
      <div className="mt-5 flex flex-1 flex-col justify-end gap-3 border-t border-rule pt-4">
        <TrackButtons jobId={job.id} status={status} />
        <a
          href={job.apply_url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-ink underline decoration-rule underline-offset-4 hover:decoration-ink"
        >
          Open career portal
        </a>
      </div>
    </article>
  );
}
