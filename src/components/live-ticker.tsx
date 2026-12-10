import Link from "next/link";
import { platformLabel } from "@/lib/jobs";
import type { Job } from "@/lib/types/database";

export function LiveTicker({ jobs }: { jobs: Job[] }) {
  const items = jobs.filter((job) => !job.is_stale).slice(0, 10);
  if (items.length === 0) {
    return null;
  }
  const loop = [...items, ...items];
  return (
    <div className="flex items-stretch border-b border-rule bg-card">
      <Link
        href="/dashboard/live-jobs"
        className="flex items-center border-r border-rule px-4 font-mono text-[0.65rem] uppercase tracking-[0.16em] text-fresh"
      >
        Live
      </Link>
      <div className="min-w-0 flex-1 overflow-hidden py-2">
        <div className="ticker-track">
          {loop.map((job, index) => (
            <span key={`${job.id}-${index}`} className="px-4 text-sm text-ink">
              <span className="font-mono text-[0.65rem] text-muted">{platformLabel(job.source_portal)}</span>{" "}
              {job.company} · {job.title}
              <span className="text-muted"> · {job.city}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
