"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TrackButtons } from "@/components/track-buttons";
import { EXPERIENCE_BANDS, INDIA_CITIES, matchesPlatform, platformLabel, postedLabel } from "@/lib/jobs";
import type { ApplicationStatus, Job } from "@/lib/types/database";

const PLATFORMS = ["All", "LinkedIn", "Naukri", "Direct Career Portal", "Startup ATS"] as const;
const FRESHNESS = ["Last 24 Hours", "Last 7 Days", "All Active (Ghost Jobs >30d Hidden)"] as const;

export function LiveJobsBoard({
  jobs,
  tracked,
  now,
}: {
  jobs: Job[];
  tracked: Record<string, ApplicationStatus>;
  now: number;
}) {
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>("All");
  const [experience, setExperience] = useState("All");
  const [location, setLocation] = useState("All India");
  const [freshness, setFreshness] = useState<(typeof FRESHNESS)[number]>("All Active (Ghost Jobs >30d Hidden)");
  const [openId, setOpenId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return jobs.filter((job) => {
      if (job.is_stale || job.freshness_status === "Stale (>30d)") {
        return false;
      }
      const age = now - new Date(job.posted_at).getTime();
      if (freshness === "Last 24 Hours" && age > 24 * 3_600_000) {
        return false;
      }
      if (freshness === "Last 7 Days" && age > 7 * 24 * 3_600_000) {
        return false;
      }
      if (!matchesPlatform(job, platform === "All" ? "all" : platform)) {
        return false;
      }
      if (experience !== "All" && job.experience_band !== experience) {
        return false;
      }
      if (location !== "All India" && job.city !== location) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const haystack = `${job.title} ${job.company} ${job.description_snippet ?? ""} ${job.role_category}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [experience, freshness, jobs, location, now, platform, query]);

  const open = jobs.find((job) => job.id === openId) ?? null;

  return (
    <div>
      <div className="grid gap-3 border border-rule bg-card p-4 md:grid-cols-2 xl:grid-cols-5">
        <label className="xl:col-span-1">
          <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">Search</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Role, company, stack"
            className="mt-2 w-full border border-rule bg-card px-2 py-2 text-sm outline-none focus:border-ink"
          />
        </label>
        <Filter label="Platform" value={platform} options={PLATFORMS} onChange={setPlatform} />
        <Filter
          label="Experience"
          value={experience}
          options={["All", ...EXPERIENCE_BANDS]}
          onChange={setExperience}
        />
        <Filter
          label="Location"
          value={location}
          options={["All India", ...INDIA_CITIES]}
          onChange={setLocation}
        />
        <Filter label="Freshness" value={freshness} options={FRESHNESS} onChange={setFreshness} />
      </div>
      <p className="mt-3 font-mono text-xs text-muted">{visible.length} open roles</p>
      <ul className="mt-3 divide-y divide-rule border border-rule bg-card">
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
                <span className="block font-mono text-[0.65rem] uppercase tracking-[0.12em] text-ink">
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
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">
              {platformLabel(open.source_portal)} · {open.company_type}
            </p>
            <h2 className="mt-3 font-display text-4xl leading-none tracking-tight">{open.title}</h2>
            <p className="mt-3 text-sm text-muted">
              {open.company} · {open.city} · {open.experience_band}
            </p>
            <p className="mt-6 text-sm leading-6 text-ink">{open.description_snippet}</p>
            <p className="mt-4 font-mono text-xs text-muted">{postedLabel(open.posted_at, now)}</p>
            <div className="mt-8 flex flex-col gap-3">
              <TrackButtons jobId={open.id} status={tracked[open.id] ?? null} />
              <a
                href={open.apply_url}
                target="_blank"
                rel="noreferrer"
                className="border border-ink px-3 py-2 text-center text-sm text-ink"
              >
                Direct career portal
              </a>
              <Link
                href={`/dashboard/ats-studio?job=${open.id}`}
                className="bg-ink px-3 py-2 text-center text-sm text-paper"
              >
                Check ATS match and tailor resume
              </Link>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function Filter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  return (
    <label>
      <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="mt-2 w-full border border-rule bg-card px-2 py-2 text-sm"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
