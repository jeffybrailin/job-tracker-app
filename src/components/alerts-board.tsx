"use client";

import { useMemo, useState } from "react";
import { useActionState } from "react";
import { JobCard } from "@/components/job-card";
import { saveAlertPreferences, type ProfileActionState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveButtonLabel } from "@/lib/ui-state";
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
  const [paused, setPaused] = useState(preferences.rules[0]?.paused ?? false);
  const [editing, setEditing] = useState(preferences.rules[0]?.id ?? "");
  const [state, action, pending] = useActionState(saveAlertPreferences, initial);
  const editingRule = editing ? preferences.rules.find((rule) => rule.id === editing) ?? null : null;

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
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
        </div>
        <div className="mt-4">
          <Switch checked={hideStale} onChange={setHideStale} label="Hide roles older than 30 days" />
        </div>
        <p className="mt-4 text-xs text-muted">
          {visible.length} role{visible.length === 1 ? "" : "s"} on this desk.
        </p>
      </section>

      <section className="border border-rule p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-ink">Alert rules</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => { setEditing(""); setPaused(false); }}>New rule</Button>
        </div>
        <ul className="mt-4 space-y-2">
          {preferences.rules.length === 0 ? <li className="text-sm text-muted">No alert rules yet.</li> : preferences.rules.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] bg-surface px-3 py-2">
              <button type="button" className="text-left text-sm font-medium" onClick={() => { setEditing(rule.id); setPaused(rule.paused); }}>{rule.name}</button>
              <form action={action}>
                <input type="hidden" name="intent" value="pause" />
                <input type="hidden" name="rule_id" value={rule.id} />
                <input type="hidden" name="paused" value={rule.paused ? "" : "on"} />
                <Button type="submit" size="sm" variant="ghost">{rule.paused ? "Resume" : "Pause"}</Button>
              </form>
            </li>
          ))}
        </ul>
        <form key={editingRule?.id ?? "new"} action={action} className="mt-6 space-y-5">
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="rule_id" value={editingRule?.id ?? ""} />
          <label className="block text-sm text-ink">Rule name
            <input name="rule_name" defaultValue={editingRule?.name ?? "Job alerts"} className="mt-2 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <CheckGroup name="roles" legend="Roles" options={ROLE_CATEGORIES} selected={editingRule?.roles ?? []} />
          <CheckGroup name="experience" legend="Experience" options={EXPERIENCE_BANDS} selected={editingRule?.experience ?? []} />
          <CheckGroup name="locations" legend="Cities" options={INDIA_CITIES} selected={editingRule?.locations ?? []} />
          <CheckGroup
            name="categories"
            legend="Opportunity types"
            options={["research_internship", "internship", "fellowship", "scholarship", "visiting_program"]}
            selected={editingRule?.categories ?? []}
          />
          <Switch checked={paused} onChange={setPaused} name="paused" label={paused ? "Rule paused" : "Rule active"} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={pending} tone={state.error ? "error" : "default"}>
              {saveButtonLabel(pending, Boolean(state.saved) && !pending && !state.error)}
            </Button>
            {editingRule ? (
              <Button type="submit" name="intent" value="delete" variant="ghost" disabled={pending}>Delete rule</Button>
            ) : null}
            {!pending && state.saved && !state.error ? <p className="text-sm text-fresh" role="status">{state.message}</p> : null}
            {state.error ? <p className="text-sm text-stale" role="alert">{state.error}</p> : null}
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
      <legend className="text-sm font-medium text-ink">{legend}</legend>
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
