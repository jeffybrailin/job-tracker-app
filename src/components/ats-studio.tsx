"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useResumeVersion } from "@/app/dashboard/actions";
import { ResumeUpload } from "@/components/resume-upload";
import { Button } from "@/components/ui/button";
import { resumeReadability, tailoredResumeText } from "@/lib/career-platform";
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
  const [assist, setAssist] = useState(false);

  function chooseJob(id: string) {
    setSelectedJob(id);
    const job = jobs.find((item) => item.id === id);
    if (!job) return;
    setTargetCompany(job.company);
    setTargetRole(job.title);
    setJd(
      `${job.title} at ${job.company}\n${job.city} · ${job.experience_band} · ${job.role_category}\n\n${job.description_snippet ?? ""}`,
    );
  }

  async function score() {
    if (pending) return;
    setPending(true);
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
          ai_consent: assist,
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

  function downloadResume() {
    const text = tailoredResumeText(currentResume, result && !result.error ? { summary: result.tailored_summary, bullets: result.bullets } : undefined);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "grow-track-resume.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  const markdown = result
    ? [`## Summary`, result.tailored_summary, "", "## Bullets", ...result.bullets.map((bullet) => `- ${bullet.after}`)].join("\n")
    : "";
  const plain = result
    ? [result.tailored_summary, "", ...result.bullets.map((bullet) => bullet.after)].join("\n")
    : "";

  return (
    <div className="space-y-5">
      <ol className="grid gap-2 text-[13px] text-muted sm:grid-cols-3">
        <li>1. Upload the PDF you want compared.</li>
        <li>2. Choose a saved role or paste a description.</li>
        <li>3. Read the estimate. It is not an employer score.</li>
      </ol>
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <h2 className="text-lg font-semibold text-ink">Current resume</h2>
        <p className="mt-1 text-sm text-muted">
          {currentResume.summary
            ? currentResume.summary
            : "No resume is stored yet. Upload a PDF to fill this in."}
        </p>
        {currentResume.skills.length > 0 ? (
          <p className="mt-3 text-[13px] text-muted">{currentResume.skills.slice(0, 12).join(" · ")}</p>
        ) : null}
        <ul className="mt-3 space-y-1 text-[13px] text-muted">
          {resumeReadability(currentResume).map((note) => <li key={note}>{note}</li>)}
        </ul>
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
        <div className="mt-4">
          <ResumeUpload allowAi onImported={(next) => { setCurrentResume(next); setResult(null); router.refresh(); }} />
        </div>
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-[10px] border border-rule bg-card p-5">
          <h2 className="text-lg font-semibold text-ink">Role to compare</h2>
          <label className="mt-4 block text-sm text-ink">
            Job from Explore
            <select
              value={selectedJob}
              onChange={(event) => chooseJob(event.target.value)}
              className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm"
            >
              <option value="">Paste a description instead</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>{job.title} · {job.company}</option>
              ))}
            </select>
          </label>
          <label className="mt-3 block text-sm">Company
            <input value={targetCompany} onChange={(event) => setTargetCompany(event.target.value)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="mt-3 block text-sm">Role
            <input value={targetRole} onChange={(event) => setTargetRole(event.target.value)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="mt-3 block text-sm">Job description
            <textarea value={jd} onChange={(event) => setJd(event.target.value)} rows={10} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
          </label>
          <label className="mt-3 flex items-start gap-2 text-sm text-muted">
            <input className="mt-1" type="checkbox" checked={assist} onChange={(event) => setAssist(event.target.checked)} />
            Optional: send relevant resume text and this job description to Gemini for draft wording. The match score is calculated locally either way.
          </label>
          <Button type="button" className="mt-4" loading={pending} disabled={jd.trim().length < 40} onClick={score}>
            Analyze resume
          </Button>
          {jd.trim().length < 40 ? <p className="mt-2 text-[13px] text-muted">Add a description of at least a few sentences.</p> : null}
          {result?.error ? <p className="mt-3 text-sm text-stale" role="alert">{result.error}</p> : null}
          {github.repos.length > 0 ? (
            <p className="mt-4 text-[13px] text-muted">
              Public GitHub used as proof: {github.repos.slice(0, 3).map((repo) => repo.name).join(", ")}.
            </p>
          ) : null}
        </section>
        <section className="rounded-[10px] border border-rule bg-card p-5">
          <h2 className="text-lg font-semibold text-ink">Estimated match</h2>
          <p className="mt-2 text-2xl font-semibold text-ink">{result && !result.error ? result.ats_score : "—"}</p>
          <p className="mt-2 max-w-md text-[13px] leading-5 text-muted">
            This number is an estimate from the resume text stored here. It is not a score from an employer system, and missing keywords are not instructions to invent experience.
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
                <Button type="button" variant="outline" size="sm" onClick={downloadResume}>Download text resume</Button>
                {copied ? <span className="text-xs text-fresh">Copied {copied}</span> : null}
              </div>
            </>
          ) : (
            <p className="mt-6 text-sm text-muted">The estimate appears after you compare a description with the stored resume.</p>
          )}
        </section>
      </div>
    </div>
  );
}
