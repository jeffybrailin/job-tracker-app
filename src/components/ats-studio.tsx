"use client";

import { ProviderChoice } from "./provider-choice";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { profileCorpus } from "@/lib/ats/score";
import { useResumeVersion } from "@/app/dashboard/actions";
import { ResumeUpload } from "@/components/resume-upload";
import { Button } from "@/components/ui/button";
import { ResumeDraft } from "@/components/resume-draft";
import { resumeReadability } from "@/lib/career-platform";
import type { GitHubData, ParsedResume, ResumeVersion, TailoredBullet } from "@/lib/types/database";

type ScoreResponse = {
  ats_score: number;
  breakdown: { keyword: number; experience: number; proof: number };
  matched_keywords: string[];
  missing_keywords: string[];
  tailored_summary: string;
  bullets: TailoredBullet[];
  model?: string;
  error?: string;
};

export type StudioJob = {
  id: string;
  title: string;
  company: string;
  city: string;
  experience_band: string;
  role_category: string;
  required_skills?: string[];
  description_snippet: string | null;
};

export function AtsStudio({
  jobId,
  company,
  role,
  initialJd,
  resume,
  github,
  jobs,
  versions,
}: {
  jobId: string | null;
  company: string;
  role: string;
  initialJd: string;
  resume: ParsedResume;
  github: GitHubData;
  jobs: StudioJob[];
  versions: ResumeVersion[];
}) {
  const router = useRouter();
  const [currentResume, setCurrentResume] = useState(resume);
  const [selectedJob, setSelectedJob] = useState(jobId ?? "");
  const [jd, setJd] = useState(initialJd);
  const [targetCompany, setTargetCompany] = useState(company);
  const [targetRole, setTargetRole] = useState(role);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [copied, setCopied] = useState("");
  const [provider, setProvider] = useState("gemini");
  const [assist, setAssist] = useState(false);

  function chooseJob(id: string) {
    setResult(null);
    setSelectedJob(id);
    const job = jobs.find((item) => item.id === id);
    if (!job) {
      setTargetCompany("");
      setTargetRole("");
      setJd("");
      return;
    }
    setTargetCompany(job.company);
    setTargetRole(job.title);
    setJd(
      `${job.title} at ${job.company}\n${job.city} · ${job.experience_band} · ${job.role_category}\n\n${job.description_snippet ?? ""}\n${job.required_skills?.length ? "Required skills: " + job.required_skills.join(", ") : ""}`,
    );
  }

  async function score() {
    if (pending) return;
    setPending(true);
    setResult(null);
    setCopied("");
    try {
      const response = await fetch("/api/agents/ats-tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jd_text: jd,
          job_id: selectedJob || null,
          company: targetCompany,
          role: targetRole,
          ai_consent: assist, ai_provider: provider,
        }),
      });
      const body = (await response.json()) as ScoreResponse;
      setResult(body);
    } catch {
      setResult({
        ats_score: 0,
        breakdown: { keyword: 0, experience: 0, proof: 0 },
        matched_keywords: [],
        missing_keywords: [],
        tailored_summary: "",
        bullets: [],
        error: "The comparison did not finish. Try again.",
      });
    } finally {
      setPending(false);
    }
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
  }

  const markdown = result
    ? [`## Summary`, result.tailored_summary, "", "## Bullets", ...result.bullets.map((bullet) => `- ${bullet.after}`)].join("\n")
    : "";
  const plain = result
    ? [result.tailored_summary, "", ...result.bullets.map((bullet) => bullet.after)].join("\n")
    : "";

  const hasEvidence = Boolean(profileCorpus(currentResume, github).trim());
  const hasResume = Boolean(currentResume.summary || currentResume.skills.length || currentResume.experience.length || currentResume.projects.length || currentResume.education.length);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className="min-w-0 rounded-2xl border border-rule bg-card p-5">
        <h2 className="mb-4 flex items-center gap-3 text-lg font-bold"><Step>1</Step>{hasResume ? "Your resume" : "Upload your resume"}</h2>
        <ResumeUpload allowAi onImported={(next) => { setCurrentResume(next); setResult(null); router.refresh(); }} />
        {hasResume && <div className="mt-5 border-t border-rule pt-4">
          <h3 className="text-sm font-semibold text-fresh">Current resume</h3>
          <p className="mt-1 text-sm text-muted">{currentResume.summary}</p>
        {currentResume.skills.length > 0 ? (
          <p className="mt-3 text-[13px] text-muted">{currentResume.skills.slice(0, 12).join(" · ")}</p>
        ) : null}
        <ul className="mt-3 space-y-1 text-[13px] text-muted">
          {resumeReadability(currentResume).map((note) => <li key={note}>{note}</li>)}
        </ul>
        </div>}
        {versions.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-ink">Saved versions</h3>
            <ul className="mt-2 divide-y divide-rule border border-rule">
              {versions.map((version) => (
                <li key={version.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[13px] text-ink">{version.label} · {version.savedAt.slice(0, 10)}</span>
                  <form action={useResumeVersion}>
                    <input type="hidden" name="version_id" value={version.id} />
                    <Button type="submit" size="sm" variant="outline">Use this version</Button>
                  </form>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">Using a version restores that extracted copy. It does not change the other copies.</p>
          </div>
        ) : null}
      </section>
      <section className="min-w-0 rounded-2xl border border-rule bg-card p-5">
          <h2 className="flex items-center gap-3 text-lg font-bold"><Step>2</Step>Choose a job</h2>
          <label className="mt-4 block text-sm text-ink">
            Select a listing
            <select
              disabled={pending} value={selectedJob}
              onChange={(event) => chooseJob(event.target.value)}
              className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm"
            >
              <option value="">Paste a description instead</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>{job.title} · {job.company}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
          <label className="mt-3 block min-w-0 text-sm">Company
            <input value={targetCompany} onChange={(event) => setTargetCompany(event.target.value)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="mt-3 block text-sm">Role
            <input value={targetRole} onChange={(event) => setTargetRole(event.target.value)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          </div>
          <label className="mt-3 block text-sm">Job description
            <textarea disabled={pending} maxLength={12000} value={jd} onChange={(event) => { setJd(event.target.value); setResult(null); }} rows={5} placeholder="Paste the job requirements here…" className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
          </label>
          <label className="mt-3 flex items-start gap-2 text-sm text-muted">
            <input className="mt-1" disabled={pending} type="checkbox" checked={assist} onChange={(event) => { setAssist(event.target.checked); setResult(null); }} />
            Allow AI tailoring using my resume summary, highlights and this job description.
          </label>
        {assist && <ProviderChoice value={provider} change={setProvider} disabled={pending} />}
          <Button type="button" className="mt-4 w-full" loading={pending} disabled={!hasEvidence || jd.trim().length < 40} onClick={score}>
            Analyze resume
          </Button>
          {!hasEvidence || jd.trim().length < 40 ? <p className="mt-2 text-[13px] text-muted">{!hasEvidence ? "Import a resume with skills or experience first." : "Enter at least 40 characters in the job description."}</p> : null}
          {result?.error ? <p className="mt-3 text-sm text-stale" role="alert">{result.error}</p> : null}
          {github.repos.length > 0 ? (
            <p className="mt-4 text-[13px] text-muted">
              Public GitHub used as proof: {github.repos.slice(0, 3).map((repo) => repo.name).join(", ")}.
            </p>
          ) : null}
        </section>
        <section aria-live="polite" className="min-w-0 rounded-2xl border border-rule bg-card p-5 lg:col-span-2">
          <h2 className="flex items-center gap-3 text-lg font-bold"><Step>3</Step>Profile match</h2>
          {result && !result.error ? <p className="mt-4 text-lg font-bold text-primary">{result.ats_score}/100</p> : null}
          <p className="mt-2 text-sm text-muted">
            {result && !result.error ? "This profile estimate includes linked GitHub evidence. See the resume-only ATS comparison below." : "Analyze your resume to see matching keywords, gaps and suggested edits."}
          </p>
          {result && !result.error ? (
            <>
              <p className="mt-4 text-[13px] text-muted">
                Keywords {result.breakdown.keyword} · Experience {result.breakdown.experience} · Proof {result.breakdown.proof}
                {result.model ? ` · ${result.model}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {result.matched_keywords.map((word) => (
                  <span key={word} className="rounded-md bg-fresh/15 px-2 py-0.5 text-xs text-fresh">{word}</span>
                ))}
                {result.missing_keywords.map((word) => (
                  <span key={word} className="rounded-md bg-stale/15 px-2 py-0.5 text-xs text-stale">{word}</span>
                ))}
              </div>
              {assist && result.model === "local" && <p role="status" className="mt-3 text-sm text-muted">No usable AI edits returned. Local tailoring applied.</p>}
              {hasResume && <ResumeDraft resume={currentResume} jd={jd} summary={result.tailored_summary} bullets={result.bullets} />}
              <details open className="mt-6">
              <summary className="cursor-pointer text-sm font-semibold">Review wording suggestions</summary>
              <h3 className="mt-6 text-base font-semibold text-ink">Suggested summary</h3>
              <p className="mt-2 text-sm leading-6">{result.tailored_summary}</p>
              <h3 className="mt-6 text-base font-semibold text-ink">Suggested bullets</h3>
              <ul className="mt-3 divide-y divide-rule rounded-[10px] border border-rule">
                {result.bullets.map((bullet) => (
                  <li key={bullet.before} className="grid gap-2 px-3 py-3 sm:grid-cols-2">
                    <p className="text-xs leading-5 text-muted">{bullet.before}</p>
                    <p className="text-xs leading-5 text-ink">{bullet.after}</p>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => copy("Markdown", markdown)}>Copy Markdown</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => copy("plain text", plain)}>Copy plain text</Button>

                {copied ? <span className="text-xs text-fresh">Copied {copied}</span> : null}
              </div>
              </details>
            </>
          ) : null}
        </section>
    </div>
  );
}

function Step({ children }: { children: string }) {
  return <span className="inline-grid size-8 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary">{children}</span>;
}
