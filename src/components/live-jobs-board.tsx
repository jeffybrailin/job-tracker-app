"use client";

import Link from "next/link";
import { useState } from "react";
import { TrackButtons } from "@/components/track-buttons";
import { Button } from "@/components/ui/button";
import { EXPERIENCE_BANDS, INDIA_CITIES, platformLabel, postedLabel } from "@/lib/jobs";
import type { ApplicationStatus, Job } from "@/lib/types/database";

export function LiveJobsBoard({
  jobs,
  tracked,
  now,
  total,
  page,
  filters,
}: {
  jobs: Job[];
  tracked: Record<string, ApplicationStatus>;
  now: number;
  total: number;
  page: number;
  filters: { q: string; city: string; experience: string; freshness: string };
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const visible = jobs;
  const pages = Math.max(1, Math.ceil(total / 40));
  const open = jobs.find((job) => job.id === openId) ?? null;

  return (
    <div>
      <form method="get" className="grid gap-3 rounded-[10px] border border-rule bg-card p-4 md:grid-cols-2 xl:grid-cols-5">
        <label className="text-sm text-ink">Search
          <input name="q" defaultValue={filters.q} placeholder="Role or company" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="text-sm text-ink">Location
          <select name="city" defaultValue={filters.city || "india"} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="india">India and remote India</option>
            <option value="all">All stored locations</option>
            {INDIA_CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
        </label>
        <label className="text-sm text-ink">Experience
          <select name="experience" defaultValue={filters.experience} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            {EXPERIENCE_BANDS.map((band) => <option key={band} value={band}>{band}</option>)}
          </select>
        </label>
        <label className="text-sm text-ink">Freshness
          <select name="freshness" defaultValue={filters.freshness || "active"} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="active">Active</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="any">Include older roles</option>
          </select>
        </label>
        <div className="flex items-end">
          <Button type="submit" className="w-full">Search</Button>
        </div>
      </form>
      <p className="mt-3 text-[13px] text-muted">{total} matching roles. Page {page} of {pages}.</p>
      <ul className={`mt-3 divide-y divide-rule border border-rule bg-card ${visible.length === 0 ? "hidden" : ""}`}>
        {visible.map((job) => (
          <li key={job.id}>
            <button
              type="button"
              onClick={() => setOpenId(job.id)}
              className="flex w-full items-baseline justify-between gap-4 px-4 py-3 text-left hover:bg-paper"
            >
              <span>
                <span className="block text-sm text-ink">{job.title}</span>
                <span className="mt-1 block text-xs text-muted">
                  {job.company} · {job.city} · {job.experience_band}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-xs text-ink">
                  {platformLabel(job.source_portal)}
                </span>
                <span className={`mt-1 block font-mono text-[0.65rem] ${job.freshness_status.startsWith("New") ? "text-fresh" : "text-muted"}`}>
                  {postedLabel(job.posted_at, now)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open ? (
        <div className="fixed inset-0 z-30 flex justify-end">
          <button type="button" aria-label="Close role" className="absolute inset-0 bg-ink/25" onClick={() => setOpenId(null)} />
          <aside className="relative flex h-full w-full max-w-md flex-col border-l border-rule bg-card p-6">
            <p className="text-[13px] text-muted">
              {platformLabel(open.source_portal)} · {open.company_type}
            </p>
            <h2 className="mt-3 text-xl font-semibold leading-snug text-ink">{open.title}</h2>
            <p className="mt-3 text-sm text-muted">
              {open.company} · {open.city} · {open.experience_band}
            </p>
            <p className="mt-6 text-sm leading-6 text-ink">{open.description_snippet}</p>
            <p className="mt-4 font-mono text-xs text-muted">{postedLabel(open.posted_at, now)}</p>
            <div className="mt-8 flex flex-col gap-3">
              <TrackButtons jobId={open.id} status={tracked[open.id] ?? null} applyUrl={open.apply_url} />
              <a
                href={open.apply_url}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-muted underline decoration-rule underline-offset-4 hover:text-ink"
              >
                View posting
              </a>
              <Link href={`/dashboard/ats-studio?job=${open.id}`} className="text-sm font-medium text-primary">
                Check the estimated resume match
              </Link>
            </div>
          </aside>
        </div>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-3">
        {page > 1 ? (
          <Link href={pageHref(filters, page - 1)} className="inline-flex h-8 items-center rounded-[9px] border border-rule bg-card px-3.5 text-sm font-medium text-ink hover:bg-surface">
            Previous
          </Link>
        ) : <span />}
        {page < pages ? (
          <Link href={pageHref(filters, page + 1)} className="inline-flex h-8 items-center rounded-[9px] border border-rule bg-card px-3.5 text-sm font-medium text-ink hover:bg-surface">
            Next
          </Link>
        ) : null}
      </div>
      {visible.length === 0 ? (
        <p className="mt-3 rounded-[10px] border border-rule bg-card px-4 py-8 text-sm text-muted">
          No stored roles match these filters.
        </p>
      ) : null}
    </div>
  );
}

function pageHref(
  filters: { q: string; city: string; experience: string; freshness: string },
  page: number,
) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.city && filters.city !== "india") params.set("city", filters.city);
  if (filters.experience) params.set("experience", filters.experience);
  if (filters.freshness && filters.freshness !== "active") params.set("freshness", filters.freshness);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/dashboard/live-jobs?${query}` : "/dashboard/live-jobs";
}
