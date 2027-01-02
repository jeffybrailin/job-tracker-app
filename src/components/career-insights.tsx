"use client";

import { useActionState, useState } from "react";
import { addManualApplication, type ProfileActionState } from "@/app/dashboard/actions";
import { compareVersions, recommendResume, statedDeadline, type CompatibilityReport } from "@/lib/ats/compatibility";
import { compareTargets, interviewPrompts, skillRoadmap } from "@/lib/career/intelligence";
import type { ParsedResume, ResumeVersion } from "@/lib/types/database";
import { Button } from "@/components/ui/button";

const initial: ProfileActionState = {};

type JobChoice = { id: string; title: string; company: string; description: string };
type ReminderNote = { title: string; dueAt: string; kind: string };

export function CareerInsights({
  report,
  resume,
  versions,
  jobs,
  company,
  role,
  description,
  applyUrl,
  deadline,
  reminders,
}: {
  report: CompatibilityReport;
  resume: ParsedResume;
  versions: ResumeVersion[];
  jobs: JobChoice[];
  company: string;
  role: string;
  description: string;
  applyUrl: string;
  deadline: string;
  reminders: ReminderNote[];
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [state, action, saving] = useActionState(addManualApplication, initial);
  const stated = deadline || statedDeadline(description) || "";
  const recommendation = versions.length ? recommendResume(versions, description, role) : null;
  const prompts = interviewPrompts(company, role, report);
  const roadmap = skillRoadmap(report);
  const dates = reminders.filter((item) => item.kind === "deadline" || item.kind === "interview" || item.kind === "follow_up");
  const compared = compareTargets(resume, [
    { id: "current", title: role || "This description", company: company || "Entered job", description },
    ...jobs.filter((job) => picked.includes(job.id)).slice(0, 3),
  ]);

  function toggle(id: string) {
    setPicked((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return current.length >= 3 ? current : [...current, id];
    });
  }

  return (
    <div className="mt-6 border-t border-rule pt-5">
      <h3 className="text-base font-semibold text-ink">Category scores</h3>
      <ul className="mt-3 divide-y divide-rule border border-rule">
        {report.categories.map((item) => (
          <li key={item.id} className="grid gap-1 px-3 py-2 sm:grid-cols-[1fr_auto] sm:items-baseline">
            <span className="text-sm text-ink">{item.label}</span>
            <span className="text-sm font-semibold text-ink">{item.score === null ? "Not stated" : `${item.score}/100`}</span>
            <span className="text-xs leading-5 text-muted sm:col-span-2">{item.note}</span>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 text-base font-semibold text-ink">Requirements</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {report.matched.map((word) => <span key={`exact-${word}`} className="rounded-md bg-fresh/15 px-2 py-0.5 text-xs text-fresh">{word} · exact</span>)}
        {report.partial.map((word) => <span key={`partial-${word}`} className="rounded-md bg-primary-soft px-2 py-0.5 text-xs text-primary">{word} · partial</span>)}
        {report.missing.map((word) => <span key={`missing-${word}`} className="rounded-md bg-stale/15 px-2 py-0.5 text-xs text-stale">{word} · missing</span>)}
      </div>
      <ul className="mt-3 divide-y divide-rule border border-rule">
        {report.requirements.map((item) => (
          <li key={`${item.priority}-${item.term}`} className="px-3 py-3 text-sm">
            <p className="font-medium text-ink">{item.term} · {item.priority} · {item.match}</p>
            <p className="mt-1 text-xs leading-5 text-muted">Job: {item.jobEvidence}</p>
            <p className="mt-1 text-xs leading-5 text-muted">Resume: {item.resumeEvidence || "No matching line on the resume."}</p>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 text-base font-semibold text-ink">Suggestions</h3>
      {report.suggestions.length ? (
        <ul className="mt-3 space-y-3">
          {report.suggestions.map((item) => (
            <li key={item.action} className="border border-rule px-3 py-3">
              <p className="text-sm text-ink">{item.action}</p>
              <p className="mt-1 text-xs leading-5 text-muted">{item.limit}</p>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-muted">No change is suggested from the requirements this description states.</p>}

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-semibold text-ink">How this score is calculated</summary>
        <p className="mt-3 text-sm leading-6 text-muted">{report.methodology}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-6 text-muted">
          {report.limitations.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </details>

      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-ink">Career notes</summary>
        <div className="mt-4 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-ink">Skill gap</h3>
            {roadmap.length ? roadmap.map((stage) => (
              <div key={stage.label} className="mt-3">
                <p className="text-sm text-ink">{stage.label}</p>
                <ul className="mt-1 space-y-2">
                  {stage.items.map((item) => (
                    <li key={item.term} className="text-sm text-muted">
                      {item.term}. {item.resource ? <a className="text-primary" href={item.resource}>Catalogued reference</a> : "No learning link is catalogued for this skill."}
                      <span className="mt-1 block text-xs leading-5">From the job: {item.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )) : <p className="mt-2 text-sm text-muted">No catalogued skill is missing from this description.</p>}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Interview practice</h3>
            <p className="mt-1 text-xs leading-5 text-muted">These prompts come from the description. They are not a prediction of what the employer will ask.</p>
            {prompts.length ? null : <p className="mt-2 text-sm text-muted">No practice prompt was built because the description does not name a company, a title, or a required skill.</p>}
            <ul className="mt-2 space-y-2">
              {prompts.map((item) => (
                <li key={item.prompt} className="text-sm text-ink">
                  <span className="text-xs uppercase tracking-wide text-muted">{item.kind}</span>
                  <span className="mt-1 block">{item.prompt}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Resume version</h3>
            {recommendation ? (
              <p className="mt-2 text-sm text-muted">{recommendation.tie ? recommendation.reason : `${recommendation.reason} This is the closest saved copy for this description.`}</p>
            ) : <p className="mt-2 text-sm text-muted">Save more than one resume version to compare copies.</p>}
            {versions.length > 1 ? <VersionDiff versions={versions} /> : null}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Compare jobs</h3>
            <p className="mt-1 text-xs leading-5 text-muted">Listed jobs use the stored snippet and required skills. Choose up to three besides the description above.</p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto border border-rule p-2">
              {jobs.slice(0, 12).map((job) => (
                <li key={job.id}>
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input type="checkbox" className="mt-1" checked={picked.includes(job.id)} onChange={() => toggle(job.id)} />
                    {job.title} · {job.company}
                  </label>
                </li>
              ))}
            </ul>
            <ul className="mt-3 divide-y divide-rule border border-rule">
              {compared.map((row) => (
                <li key={row.id} className="px-3 py-2 text-sm">
                  <span className="text-ink">{row.title} · {row.company}</span>
                  <span className="mt-1 block text-muted">{row.score}/100{row.missing.length ? ` · Missing ${row.missing.join(", ")}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Dates</h3>
            <p className="mt-2 text-sm text-muted">{stated ? `This description states ${stated}.` : "No deadline is written in this description."}</p>
            {dates.length ? (
              <ul className="mt-2 space-y-1 text-sm text-muted">
                {dates.map((item) => <li key={`${item.kind}-${item.dueAt}-${item.title}`}>{item.kind.replaceAll("_", " ")} · {item.title} · {item.dueAt}</li>)}
              </ul>
            ) : <p className="mt-2 text-sm text-muted">No open deadline, interview, or follow-up reminder is stored.</p>}
            <a className="mt-2 inline-block text-sm text-primary" href="/dashboard/settings">Add a reminder in Settings</a>
          </div>

          <form action={action}>
            <input type="hidden" name="company" value={company} />
            <input type="hidden" name="title" value={role} />
            <input type="hidden" name="url" value={applyUrl} />
            <Button type="submit" variant="outline" size="sm" loading={saving} disabled={!company.trim() || !role.trim()}>Save in Applications</Button>
            <p className="mt-2 text-xs leading-5 text-muted">This adds the company and role with status Saved. It does not mark the application as sent.</p>
            {state.message ? <p className="mt-2 text-sm text-fresh" role="status">{state.message}</p> : null}
            {state.error ? <p className="mt-2 text-sm text-stale" role="alert">{state.error}</p> : null}
          </form>
        </div>
      </details>
    </div>
  );
}

function VersionDiff({ versions }: { versions: ResumeVersion[] }) {
  const [leftId, setLeftId] = useState(versions[0]?.id ?? "");
  const [rightId, setRightId] = useState(versions[1]?.id ?? "");
  const left = versions.find((item) => item.id === leftId) ?? versions[0];
  const right = versions.find((item) => item.id === rightId) ?? versions[1];
  if (!left || !right) return null;
  const diff = compareVersions(left.resume, right.resume);
  return (
    <div className="mt-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm text-ink">Earlier copy
          <select className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm" value={left.id} onChange={(event) => setLeftId(event.target.value)}>
            {versions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="text-sm text-ink">Later copy
          <select className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm" value={right.id} onChange={(event) => setRightId(event.target.value)}>
            {versions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 text-sm text-muted">
        {diff.summaryChanged ? "The summary text differs. " : "The summary text matches. "}
        Skills added: {diff.skillsAdded.join(", ") || "none"}. Skills removed: {diff.skillsRemoved.join(", ") || "none"}.
        Experience entries: {diff.experienceCount[0]} and {diff.experienceCount[1]}.
      </p>
    </div>
  );
}
