"use client";

import { useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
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
}: {
  jobId: string | null;
  company: string;
  role: string;
  initialJd: string;
  resume: ParsedResume;
  github: GitHubData;
  jobs: StudioJob[];
}) {
  const router = useRouter();
  const [currentResume, setCurrentResume] = useState(resume);
  const [phase, setPhase] = useState<"idle" | "uploading" | "parsing">("idle");
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [selectedJob, setSelectedJob] = useState(jobId ?? "");
  const [jd, setJd] = useState(initialJd);
  const [targetCompany, setTargetCompany] = useState(company);
  const [targetRole, setTargetRole] = useState(role);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [copied, setCopied] = useState("");

  function validate(file: File) {
    const namedPdf = file.name.toLowerCase().endsWith(".pdf");
    const typedPdf = file.type === "application/pdf" || file.type === "";
    if (!namedPdf || !typedPdf || file.size > 5 * 1024 * 1024) {
      return "Choose a PDF resume smaller than 5 MB.";
    }
    return null;
  }

  function uploadFile(file: File) {
    const invalid = validate(file);
    setUploadError(invalid);
    setUploadSuccess(false);
    if (invalid) return;
    setPhase("uploading");
    setProgress(0);
    const form = new FormData();
    form.set("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/connectors/resume");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const next = Math.round((event.loaded / event.total) * 100);
        setProgress(next);
        if (next >= 100) setPhase("parsing");
      }
    };
    xhr.onerror = () => {
      setPhase("idle");
      setUploadError("The upload did not finish. Check your connection and try again.");
    };
    xhr.onload = () => {
      setPhase("idle");
      let payload: { resume?: ParsedResume; error?: string } = {};
      try {
        payload = JSON.parse(xhr.responseText) as { resume?: ParsedResume; error?: string };
      } catch {
        setUploadError("The server returned an unreadable response.");
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300 || !payload.resume) {
        setUploadError(payload.error ?? "Could not read this PDF.");
        return;
      }
      setCurrentResume(payload.resume);
      setResult(null);
      setUploadSuccess(true);
      router.refresh();
    };
    xhr.send(form);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) uploadFile(file);
  }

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
  const busy = phase !== "idle";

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
        <label
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDrop}
          className="mt-4 flex cursor-pointer flex-col items-center gap-2 rounded-[10px] border border-dashed border-rule bg-paper px-4 py-8 text-center"
        >
          <FileText className="size-5 text-muted" aria-hidden />
          <span className="text-sm font-medium text-ink">
            {phase === "uploading" ? `Uploading ${progress}%` : phase === "parsing" ? "Reading the PDF" : "Drop a PDF here, or choose a file"}
          </span>
          <span className="text-[13px] text-muted">PDF only, up to 5 MB. This replaces the stored resume.</span>
          <input
            type="file"
            className="sr-only"
            accept="application/pdf,.pdf"
            disabled={busy}
            aria-label="Upload PDF resume"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) uploadFile(file);
              event.target.value = "";
            }}
          />
        </label>
        {busy ? (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
            <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${phase === "parsing" ? 100 : progress}%` }} />
          </div>
        ) : null}
        {uploadError ? <p role="alert" className="mt-3 text-sm text-stale">{uploadError}</p> : null}
        {uploadSuccess ? <p role="status" className="mt-3 text-sm text-fresh">Resume uploaded. The text below is what was read from the PDF.</p> : null}
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-[10px] border border-rule bg-card p-5">
          <h2 className="text-lg font-semibold text-ink">Role to compare</h2>
          <label className="mt-4 block text-sm text-ink">
            Saved role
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
