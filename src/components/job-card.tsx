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
    <article className="flex h-full flex-col rounded-xl border border-rule bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-surface px-2 py-0.5 text-[12px] text-muted">
          {job.freshness_status}
        </span>
        {match ? (
          <span className="rounded-md bg-primary-soft px-2 py-0.5 text-xs text-primary">Matches an alert</span>
        ) : null}
        {job.is_stale ? (
          <span className="rounded-md bg-stale/15 px-2 py-0.5 text-xs text-stale">Older than 30 days</span>
        ) : null}
      </div>
      <h3 className="mt-3 text-base font-semibold leading-5 text-ink">
        {job.title}
      </h3>
      <p className="mt-1 text-sm text-ink">
        {job.company}
        <span className="text-muted"> · {job.city}</span>
      </p>
      <p className="mt-3 text-sm leading-6 text-muted">{job.description_snippet}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs text-muted">
        <div>
          <dt>Experience</dt>
          <dd className="mt-1 text-ink">{job.experience_band}</dd>
        </div>
        <div>
          <dt>Role</dt>
          <dd className="mt-1 text-ink">{job.role_category}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd className="mt-1 text-ink">{job.source_portal}</dd>
        </div>
        <div>
          <dt>Company type</dt>
          <dd className="mt-1 text-ink">{job.company_type}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-muted">{postedLabel(job.posted_at, now)}</p>
      <div className="mt-5 flex flex-1 flex-col justify-end gap-3 border-t border-rule pt-4">
        <TrackButtons jobId={job.id} status={status} applyUrl={job.apply_url} availability={job.availability_state} listingStatus={job.listing_status} />
        <a
          href={job.apply_url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-muted underline decoration-rule underline-offset-4 hover:text-ink"
        >
          View posting
        </a>
      </div>
    </article>
  );
}
