"use client";

import { useMemo, useState } from "react";
import { useActionState } from "react";
import { JobCard } from "@/components/job-card";
import { saveAlertPreferences, type ProfileActionState } from "@/app/dashboard/actions";
import {
  EXPERIENCE_BANDS,
  INDIA_CITIES,
  ROLE_CATEGORIES,
  SOURCE_OPTIONS,
  jobMatchesPreferences,
  matchesSource,
} from "@/lib/jobs";
import type { AlertPreferences, ApplicationStatus, Job } from "@/lib/types/database";

const initial: ProfileActionState = {};

export function AlertsBoard({
  jobs,
  preferences,
  tracked,
  now,
}: {
  jobs: Job[];
  preferences: AlertPreferences;
  tracked: Record<string, ApplicationStatus>;
  now: number;
}) {
  const [role, setRole] = useState("all");
  const [experience, setExperience] = useState("all");
  const [location, setLocation] = useState("all");
  const [source, setSource] = useState("all");
  const [hideStale, setHideStale] = useState(true);
  const [state, action, pending] = useActionState(saveAlertPreferences, initial);

  const visible = useMemo(
    () =>
      jobs.filter((job) => {
        if (hideStale && (job.is_stale || job.freshness_status === "Stale (>30d)")) {
          return false;
        }
        if (role !== "all" && job.role_category !== role) {
          return false;
        }
        if (experience !== "all" && job.experience_band !== experience) {
          return false;
        }
        if (location !== "all" && job.city !== location) {
          return false;
        }
        return matchesSource(job, source);
      }),
    [jobs, hideStale, role, experience, location, source],
  );

  return (
    <div className="space-y-8">
      <section className="border border-rule bg-card p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <Select label="Job role" value={role} onChange={setRole} options={["all", ...ROLE_CATEGORIES]} />
          <Select
            label="Experience"
            value={experience}
            onChange={setExperience}
            options={["all", ...EXPERIENCE_BANDS]}
          />
          <Select
            label="Location"
            value={location}
            onChange={setLocation}
            options={["all", ...INDIA_CITIES]}
          />
          <Select
            label="Source"
            value={source}
            onChange={setSource}
            options={SOURCE_OPTIONS.map((option) => option.value)}
            labels={Object.fromEntries(SOURCE_OPTIONS.map((option) => [option.value, option.label]))}
          />
          <label className="flex items-end gap-2 pb-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={hideStale}
              onChange={(event) => setHideStale(event.target.checked)}
            />
            Hide stale (&gt;30 days)
          </label>
        </div>
        <p className="mt-4 text-xs text-muted">
          {visible.length} role{visible.length === 1 ? "" : "s"} on this desk.
        </p>
      </section>

      <section className="border border-rule p-5">
        <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Alert rule</p>
        <h2 className="mt-2 font-display text-3xl tracking-tight">Watch the cities and roles you want.</h2>
        <form action={action} className="mt-6 space-y-5">
          <CheckGroup name="roles" legend="Roles" options={ROLE_CATEGORIES} selected={preferences.roles} />
          <CheckGroup
            name="experience"
            legend="Experience"
            options={EXPERIENCE_BANDS}
            selected={preferences.experience}
          />
          <CheckGroup
            name="locations"
            legend="India cities"
            options={INDIA_CITIES}
            selected={preferences.locations}
          />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="enabled" defaultChecked={preferences.enabled} />
            Alerts enabled
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="bg-ink px-4 py-2 text-sm text-paper disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save alert rule"}
            </button>
            {state.message ? <p className="text-sm text-ink">{state.message}</p> : null}
            {state.error ? <p className="text-sm text-accent">{state.error}</p> : null}
          </div>
        </form>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {visible.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            now={now}
            status={tracked[job.id] ?? null}
            match={jobMatchesPreferences(job, preferences, now)}
          />
        ))}
      </div>
      {visible.length === 0 ? (
        <p className="border border-rule bg-card px-4 py-6 text-sm text-muted">
          No roles match these filters. Stale posts stay hidden until you turn that off.
        </p>
      ) : null}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  labels,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  labels?: Record<string, string>;
}) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 w-full border border-rule bg-paper px-2 py-2 text-sm text-ink"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option === "all" ? "All" : (labels?.[option] ?? option)}
          </option>
        ))}
      </select>
    </label>
  );
}

function CheckGroup({
  name,
  legend,
  options,
  selected,
}: {
  name: string;
  legend: string;
  options: readonly string[];
  selected: string[];
}) {
  return (
    <fieldset>
      <legend className="text-xs uppercase tracking-[0.16em] text-muted">{legend}</legend>
      <div className="mt-3 flex flex-wrap gap-3">
        {options.map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" name={name} value={option} defaultChecked={selected.includes(option)} />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
