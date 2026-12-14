"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { GrowIcon } from "@/components/grow-icon";
import type { GitHubData, ParsedResume, TailoredBullet } from "@/lib/types/database";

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

export function AtsStudio({
  jobId,
  company,
  role,
  initialJd,
  resume,
  github,
}: {
  jobId: string | null;
  company: string;
  role: string;
  initialJd: string;
  resume: ParsedResume;
  github: GitHubData;
}) {
  const router = useRouter();
  const [currentResume, setCurrentResume] = useState(resume);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [jd, setJd] = useState(initialJd);
  const [targetCompany, setTargetCompany] = useState(company);
  const [targetRole, setTargetRole] = useState(role);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [copied, setCopied] = useState("");

  async function uploadResume(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploadSuccess(false);
    const namedPdf = file.name.toLowerCase().endsWith(".pdf");
    const typedPdf = file.type === "application/pdf" || file.type === "";
    if (!namedPdf || !typedPdf || file.size > 5 * 1024 * 1024) {
      setUploadError("Choose a PDF resume smaller than 5 MB.");
      event.target.value = "";
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/connectors/resume", { method: "POST", body: form });
      const payload = (await response.json()) as { resume?: ParsedResume; error?: string };
      if (!response.ok || !payload.resume) throw new Error(payload.error ?? "Could not process the resume.");
      setCurrentResume(payload.resume);
      setResult(null);
      setUploadSuccess(true);
      router.refresh();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Resume upload failed.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function score() {
    setPending(true);
    setCopied("");
    const response = await fetch("/api/agents/ats-tailor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jd_text: jd,
        job_id: jobId,
        company: targetCompany,
        role: targetRole,
      }),
    });
    const body = (await response.json()) as ScoreResponse;
    setPending(false);
    setResult(body);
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

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-rule bg-card p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary-soft p-3 text-primary"><GrowIcon name="upload" size={22} /></span>
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight">Your resume</h2>
            <p className="mt-1 text-sm text-muted">Upload a PDF here, then compare it with any job description. You can also manage it in your profile.</p>
          </div>
        </div>
        <label className="mt-4 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-rule bg-paper p-6 text-center transition-colors hover:border-primary">
          <GrowIcon name="resume" size={25} className="text-primary" />
          <span className="text-sm font-semibold text-ink">{uploading ? "Reading resume…" : "Choose PDF resume"}</span>
          <span className="text-xs text-muted">PDF only · Up to 5 MB · Replaces your current parsed resume</span>
          <input type="file" className="sr-only" accept="application/pdf,.pdf" disabled={uploading} onChange={uploadResume} aria-label="Upload PDF resume" />
        </label>
        {uploadError && <p role="alert" className="mt-3 text-sm text-stale">{uploadError}</p>}
        {uploadSuccess && <p role="status" className="mt-3 text-sm text-fresh">Resume uploaded and parsed successfully.</p>}
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-rule bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold tracking-tight">Profile on file</h2>
        <p className="mt-3 text-sm leading-6 text-muted">{currentResume.summary || "No summary parsed yet."}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {currentResume.skills.slice(0, 12).map((skill) => (
            <span key={skill} className="border border-rule px-2 py-0.5 font-mono text-[0.68rem]">
              {skill}
            </span>
          ))}
        </div>
        <ul className="mt-4 space-y-2 text-sm">
          {currentResume.experience.slice(0, 3).map((item) => (
            <li key={`${item.company}-${item.role}`}>
              {item.role} · {item.company}
            </li>
          ))}
          {github.repos.slice(0, 3).map((repo) => (
            <li key={repo.name} className="text-muted">
              {repo.name}
              {repo.language ? ` · ${repo.language}` : ""} · {repo.stars} stars
            </li>
          ))}
        </ul>
        <label className="mt-6 block text-sm">
          Company
          <input
            value={targetCompany}
            onChange={(event) => setTargetCompany(event.target.value)}
            className="mt-1 w-full border border-rule px-2 py-2"
          />
        </label>
        <label className="mt-3 block text-sm">
          Role
          <input
            value={targetRole}
            onChange={(event) => setTargetRole(event.target.value)}
            className="mt-1 w-full border border-rule px-2 py-2"
          />
        </label>
        <label className="mt-3 block text-sm">
          Job description
          <textarea
            value={jd}
            onChange={(event) => setJd(event.target.value)}
            rows={12}
            className="mt-1 w-full border border-rule px-2 py-2 leading-6"
          />
        </label>
        <button
          type="button"
          disabled={pending || jd.trim().length < 40}
          onClick={score}
          className="mt-4 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Scoring…" : "Score and tailor"}
        </button>
        {result?.error ? <p className="mt-3 text-sm text-stale">{result.error}</p> : null}
      </section>
      <section className="border border-rule bg-card p-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Estimated match</p>
            <p className="mt-2 font-display text-6xl tracking-tight text-ink">
              {result && !result.error ? result.ats_score : "—"}
            </p>
            <p className="mt-2 max-w-56 text-xs leading-5 text-muted">
              An estimate from your stored resume. Not an employer ATS score.
            </p>
          </div>
          {result && !result.error ? (
            <p className="text-right font-mono text-[0.68rem] leading-5 text-muted">
              Keyword {result.breakdown.keyword}
              <br />
              Experience {result.breakdown.experience}
              <br />
              Proof {result.breakdown.proof}
              <br />
              {result.model}
            </p>
          ) : (
            <p className="max-w-48 text-right text-xs leading-5 text-muted">
              The estimate appears after you compare this description with your resume.
            </p>
          )}
        </div>
        {result && !result.error ? (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              {result.matched_keywords.map((word) => (
                <span key={word} className="border border-fresh px-2 py-0.5 font-mono text-[0.68rem] text-fresh">
                  {word}
                </span>
              ))}
              {result.missing_keywords.map((word) => (
                <span key={word} className="border border-stale px-2 py-0.5 font-mono text-[0.68rem] text-stale">
                  {word}
                </span>
              ))}
            </div>
            <h3 className="mt-6 font-display text-2xl tracking-tight">Tailored summary</h3>
            <p className="mt-2 text-sm leading-6">{result.tailored_summary}</p>
            <h3 className="mt-6 font-display text-2xl tracking-tight">Bullets</h3>
            <ul className="mt-3 divide-y divide-rule border border-rule">
              {result.bullets.map((bullet) => (
                <li key={bullet.before} className="grid gap-2 px-3 py-3 sm:grid-cols-2">
                  <p className="text-xs leading-5 text-muted">{bullet.before}</p>
                  <p className="text-xs leading-5 text-ink">{bullet.after}</p>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => copy("markdown", markdown)} className="border border-rule px-3 py-1.5 text-sm">
                Copy Markdown
              </button>
              <button type="button" onClick={() => copy("plain", plain)} className="border border-rule px-3 py-1.5 text-sm">
                Copy plain text
              </button>
              {copied ? <span className="font-mono text-xs text-fresh">Copied {copied}</span> : null}
            </div>
          </>
        ) : null}
      </section>
      </div>
    </div>
  );
}
