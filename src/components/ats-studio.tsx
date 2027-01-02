"use client";

import { ProviderChoice } from "./provider-choice";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { profileCorpus } from "@/lib/ats/score";
import { useResumeVersion } from "@/app/dashboard/actions";
import { ResumeUpload } from "@/components/resume-upload";
import { Button } from "@/components/ui/button";
import { ResumeDraft } from "@/components/resume-draft";
import { CareerInsights } from "@/components/career-insights";
import { resumeReadability } from "@/lib/career-platform";
import type { CompatibilityReport } from "@/lib/ats/compatibility";
import { resumeFileProblem } from "@/lib/resume/upload-policy";
import { listedCompanies, normalizeTarget } from "@/lib/career/intelligence";
import type { ResumeAnalysisRecord } from "@/lib/dashboard-data";
import type { GitHubData, ParsedResume, ResumeVersion, StoredJobTarget, TailoredBullet } from "@/lib/types/database";

type ScoreResponse = {
  ats_score: number;
  breakdown: { keyword: number; experience: number; proof: number };
  matched_keywords: string[];
  missing_keywords: string[];
  tailored_summary: string;
  bullets: TailoredBullet[];
  id?: string;
  created_at?: string;
  model?: string;
  report?: CompatibilityReport;
  saved_target?: StoredJobTarget | null;
  saved_version?: { id: string; label: string; savedAt: string } | null;
  error?: string;
};

export type StudioJob = {
  id: string;
  title: string;
  company: string;
  city: string;
  location?: string;
  experience_band: string;
  role_category: string;
  required_skills?: string[];
  description_snippet: string | null;
  apply_url?: string;
  application_deadline?: string | null;
  stipend_min?: number | null;
  stipend_max?: number | null;
  compensation_currency?: string | null;
};

const field = "mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm";

function failed(error: string): ScoreResponse {
  return {
    ats_score: 0,
    breakdown: { keyword: 0, experience: 0, proof: 0 },
    matched_keywords: [],
    missing_keywords: [],
    tailored_summary: "",
    bullets: [],
    error,
  };
}

function payLabel(job: StudioJob) {
  const min = typeof job.stipend_min === "number" ? job.stipend_min : null;
  const max = typeof job.stipend_max === "number" ? job.stipend_max : null;
  if (min === null && max === null) return "";
  const amount = min !== null && max !== null ? `${min}–${max}` : String(min ?? max);
  return [amount, job.compensation_currency || ""].filter(Boolean).join(" ");
}

function jobText(job: StudioJob) {
  return `${job.title} at ${job.company}\n${job.city} · ${job.experience_band} · ${job.role_category}\n\n${job.description_snippet ?? ""}\n${job.required_skills?.length ? "Required skills: " + job.required_skills.join(", ") : ""}`;
}

export function AtsStudio({
  jobId,
  company,
  role,
  initialJd,
  resume,
  github,
  jobs,
  versions,
  externalJobs,
  analyses,
  reminders,
}: {
  jobId: string | null;
  company: string;
  role: string;
  initialJd: string;
  resume: ParsedResume;
  github: GitHubData;
  jobs: StudioJob[];
  versions: ResumeVersion[];
  externalJobs: StoredJobTarget[];
  analyses: ResumeAnalysisRecord[];
  reminders: { title: string; dueAt: string; kind: string }[];
}) {
  const router = useRouter();
  const companies = listedCompanies(jobs.map((item) => item.company));
  const [currentResume, setCurrentResume] = useState(resume);
  const [localVersions, setLocalVersions] = useState(versions);
  const [localExternal, setLocalExternal] = useState(externalJobs);
  const [history, setHistory] = useState(analyses);
  const [skillsDraft, setSkillsDraft] = useState(resume.skills.join(", "));
  const [certsDraft, setCertsDraft] = useState((resume.certifications ?? []).join("\n"));
  const [awardsDraft, setAwardsDraft] = useState((resume.achievements ?? []).join("\n"));
  const [selectedJob, setSelectedJob] = useState(jobId ?? "");
  const [companyPick, setCompanyPick] = useState(company && !companies.includes(company) ? "other" : companies.includes(company) ? company : "");
  const [jd, setJd] = useState(initialJd);
  const [targetCompany, setTargetCompany] = useState(company);
  const [targetRole, setTargetRole] = useState(role);
  const [location, setLocation] = useState("");
  const [employment, setEmployment] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("");
  const [compensation, setCompensation] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [deadline, setDeadline] = useState("");
  const [pending, setPending] = useState(false);
  const [readingJob, setReadingJob] = useState(false);
  const [jobFileNote, setJobFileNote] = useState("");
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [savedNote, setSavedNote] = useState("");
  const [copied, setCopied] = useState("");
  const [provider, setProvider] = useState("gemini");
  const [assist, setAssist] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);

  const editedResume = (): ParsedResume => ({
    ...currentResume,
    skills: skillsDraft.split(",").map((item) => item.trim()).filter(Boolean),
    certifications: certsDraft.split("\n").map((item) => item.trim()).filter(Boolean),
    achievements: awardsDraft.split("\n").map((item) => item.trim()).filter(Boolean),
    contact: currentResume.contact ?? { email: "", phone: "", location: "" },
  });

  function adopt(next: ParsedResume) {
    setCurrentResume(next);
    setSkillsDraft(next.skills.join(", "));
    setCertsDraft((next.certifications ?? []).join("\n"));
    setAwardsDraft((next.achievements ?? []).join("\n"));
    setResult(null);
    router.refresh();
  }

  function chooseJob(id: string) {
    setResult(null);
    setSavedNote("");
    setSelectedJob(id);
    const job = jobs.find((item) => item.id === id);
    if (!job) return;
    setCompanyPick(job.company);
    setTargetCompany(job.company);
    setTargetRole(job.title);
    setLocation(job.city || job.location || "");
    setExperienceLevel(job.experience_band || "");
    setApplyUrl(job.apply_url || "");
    setCompensation(payLabel(job));
    setDeadline(job.application_deadline && /^\d{4}-\d{2}-\d{2}/.test(job.application_deadline) ? job.application_deadline.slice(0, 10) : "");
    setJd(jobText(job));
  }

  function chooseExternal(id: string) {
    const job = localExternal.find((item) => item.id === id);
    if (!job) return;
    setSelectedJob("");
    setCompanyPick("other");
    setTargetCompany(job.company);
    setTargetRole(job.title);
    setLocation(job.location);
    setEmployment(job.employmentType === "not stated" ? "" : job.employmentType);
    setExperienceLevel(job.experienceLevel);
    setCompensation(job.compensation);
    setApplyUrl(job.applyUrl);
    setDeadline(job.deadline);
    setJd(job.description);
    setResult(null);
    setSavedNote("");
  }

  function restore(analysis: ResumeAnalysisRecord) {
    setTargetCompany(analysis.company);
    setTargetRole(analysis.role);
    setJd(analysis.description);
    setSelectedJob(analysis.jobId ?? "");
    setCompanyPick(analysis.jobId ? companies.find((name) => name === analysis.company) ?? "" : analysis.company ? "other" : "");
    setResult(null);
    setSavedNote(`Saved score from ${analysis.createdAt.slice(0, 10) || "an earlier analysis"}: ${analysis.score}/100. Analyze again for the category breakdown.`);
  }

  async function readJobFile(file: File | null) {
    setJobFileNote("");
    if (!file) return;
    const problem = resumeFileProblem(file, "job description");
    if (problem) {
      setJobFileNote(problem);
      return;
    }
    setReadingJob(true);
    setJobFileNote("Reading the job description…");
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/agents/job-text", { method: "POST", body: form });
      const body = await response.json().catch(() => null) as { text?: string; error?: string } | null;
      if (!response.ok || !body?.text) {
        setJobFileNote(body?.error ?? "That file could not be read. Paste the description instead.");
        return;
      }
      setJd(body.text);
      setResult(null);
      setJobFileNote("The description was read from the file. The file itself is not stored.");
    } catch {
      setJobFileNote("The upload could not reach Grow Track. Paste the description instead.");
    } finally {
      setReadingJob(false);
    }
  }

  async function score() {
    if (pending) return;
    const nextResume = editedResume();
    setCurrentResume(nextResume);
    const external = companyPick === "other";
    if (external) {
      const normalized = normalizeTarget({
        source: "external",
        company: targetCompany,
        title: targetRole,
        description: jd,
        location,
        employmentType: employment,
        experienceLevel,
        compensation,
        applyUrl,
        deadline,
      });
      if ("error" in normalized) {
        setResult(failed(normalized.error));
        return;
      }
    }
    setPending(true);
    setResult(null);
    setCopied("");
    setSavedNote("");
    try {
      const response = await fetch("/api/agents/ats-tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jd_text: jd,
          job_id: external ? null : selectedJob || null,
          company: targetCompany,
          role: targetRole,
          ai_consent: assist, ai_provider: provider,
          resume: nextResume,
          target: {
            source: external ? "external" : "catalog",
            location,
            employmentType: employment,
            experienceLevel,
            compensation,
            applyUrl,
            deadline,
          },
        }),
      });
      const body = (await response.json()) as ScoreResponse;
      setResult(body.error ? failed(body.error) : body);
      if (!body.error && body.id) {
        setHistory((current) => [{
          id: body.id ?? "",
          company: targetCompany,
          role: targetRole,
          score: body.ats_score,
          createdAt: body.created_at ?? new Date().toISOString(),
          jobId: external ? null : selectedJob || null,
          matched: body.matched_keywords,
          missing: body.missing_keywords,
          description: jd,
        }, ...current.filter((item) => item.id !== body.id)].slice(0, 12));
      }
      if (body.saved_target) setLocalExternal((current) => [body.saved_target!, ...current.filter((item) => item.id !== body.saved_target?.id)].slice(0, 8));
      if (body.saved_version) {
        setLocalVersions((current) => [{ ...body.saved_version!, resume: nextResume }, ...current.filter((item) => item.id !== body.saved_version?.id)].slice(0, 6));
      }
    } catch {
      setResult(failed("The comparison did not finish. Try again."));
    } finally {
      setPending(false);
    }
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
  }

  const preview = editedResume();
  const visibleJobs = companyPick && companyPick !== "other" ? jobs.filter((job) => job.company === companyPick) : jobs;
  const markdown = result
    ? [`## Summary`, result.tailored_summary, "", "## Bullets", ...result.bullets.map((bullet) => `- ${bullet.after}`)].join("\n")
    : "";
  const plain = result
    ? [result.tailored_summary, "", ...result.bullets.map((bullet) => bullet.after)].join("\n")
    : "";
  const hasEvidence = Boolean(profileCorpus(preview, github).trim());
  const hasResume = Boolean(preview.summary || preview.skills.length || preview.experience.length || preview.projects.length || preview.education.length || (preview.certifications ?? []).length || (preview.achievements ?? []).length);
  const contact = [preview.contact?.email, preview.contact?.phone, preview.contact?.location].filter(Boolean).join(" · ");

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className="min-w-0 rounded-2xl border border-rule bg-card p-5">
        <h2 className="mb-4 flex items-center gap-3 text-lg font-bold"><Step>1</Step>{hasResume ? "Your resume" : "Upload your resume"}</h2>
        <ResumeUpload allowAi onImported={adopt} />
        {hasResume ? (
          <div className="mt-5 border-t border-rule pt-4">
            <h3 className="text-sm font-semibold text-fresh">Current resume</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div><dt className="text-xs text-muted">Contact</dt><dd className="text-ink">{contact || "No contact line was extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Summary</dt><dd className="text-ink">{preview.summary || "No summary was extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Skills</dt><dd className="text-ink">{preview.skills.slice(0, 12).join(" · ") || "No skills were extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Experience</dt><dd className="text-ink">{preview.experience.length ? preview.experience.slice(0, 3).map((item) => [item.role, item.company].filter(Boolean).join(" · ")).join("; ") : "No experience was extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Education</dt><dd className="text-ink">{preview.education.length ? preview.education.map((item) => [item.degree, item.institution].filter(Boolean).join(" · ")).join("; ") : "No education was extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Projects</dt><dd className="text-ink">{preview.projects.length ? preview.projects.slice(0, 4).map((item) => item.name).filter(Boolean).join(" · ") : "No projects were extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Certifications</dt><dd className="text-ink">{preview.certifications?.length ? preview.certifications.join(" · ") : "No certifications were extracted."}</dd></div>
              <div><dt className="text-xs text-muted">Achievements</dt><dd className="text-ink">{preview.achievements?.length ? preview.achievements.join(" · ") : "No achievements were extracted."}</dd></div>
            </dl>
            <ul className="mt-3 space-y-1 text-[13px] text-muted">
              {resumeReadability(preview).map((note) => <li key={note}>{note}</li>)}
            </ul>
          </div>
        ) : null}
        <details className="mt-4" onToggle={(event) => setCardsOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-semibold text-ink">Edit resume cards</summary>
          {cardsOpen ? <div className="mt-3 space-y-3">
            <label className="block text-sm text-ink">Summary
              <textarea value={currentResume.summary} rows={4} onChange={(event) => { setCurrentResume({ ...currentResume, summary: event.target.value }); setResult(null); }} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
            </label>
            <label className="block text-sm text-ink">Skills
              <input value={skillsDraft} onChange={(event) => { setSkillsDraft(event.target.value); setResult(null); }} className={field} />
            </label>
            <label className="block text-sm text-ink">Certifications
              <textarea value={certsDraft} rows={3} onChange={(event) => { setCertsDraft(event.target.value); setResult(null); }} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
            </label>
            <label className="block text-sm text-ink">Achievements
              <textarea value={awardsDraft} rows={3} onChange={(event) => { setAwardsDraft(event.target.value); setResult(null); }} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
            </label>
            {currentResume.experience.map((item, index) => (
              <label key={`${item.company}-${index}`} className="block text-sm text-ink">
                {item.role || "Experience"} highlights
                <textarea aria-label={`${item.role || "Experience"} highlights`} value={item.highlights.join("\n")} rows={3} onChange={(event) => {
                  const highlights = event.target.value.split("\n");
                  setCurrentResume((current) => ({ ...current, experience: current.experience.map((row, rowIndex) => rowIndex === index ? { ...row, highlights } : row) }));
                  setResult(null);
                }} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
              </label>
            ))}
            <a href="/dashboard/profile" className="inline-block text-sm text-primary">Edit every card on your profile</a>
          </div> : null}
        </details>
        {localVersions.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-ink">Saved versions</h3>
            <ul className="mt-2 divide-y divide-rule border border-rule">
              {localVersions.map((version) => (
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
        <h2 className="flex items-center gap-3 text-lg font-bold"><Step>2</Step>Analyse any job</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Choose a listed company or Other. Paste the description from any site. Grow Track does not open the link to read it.</p>
        <label className="mt-4 block text-sm text-ink">Company source
          <select value={companyPick} disabled={pending} onChange={(event) => {
            const value = event.target.value;
            setCompanyPick(value);
            setResult(null);
            if (value === "other") {
              setSelectedJob("");
              setTargetCompany("");
            } else if (value) {
              setTargetCompany(value);
              if (selectedJob && jobs.find((job) => job.id === selectedJob)?.company !== value) setSelectedJob("");
            }
          }} className={field}>
            <option value="">Listed companies</option>
            {companies.map((name) => <option key={name} value={name}>{name}</option>)}
            <option value="other">Other</option>
          </select>
        </label>
        {companyPick === "other" ? <p className="mt-2 text-[13px] text-muted">This job stays in your account. It is not added to the public catalog.</p> : null}
        {companyPick === "other" && localExternal.length > 0 ? (
          <label className="mt-3 block text-sm text-ink">Saved external jobs
            <select defaultValue="" onChange={(event) => chooseExternal(event.target.value)} className={field}>
              <option value="">Enter a new job</option>
              {localExternal.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}
            </select>
          </label>
        ) : null}
        {companyPick !== "other" ? (
          <label className="mt-3 block text-sm text-ink">Select a listing
            <select disabled={pending} value={selectedJob} onChange={(event) => chooseJob(event.target.value)} className={field}>
              <option value="">Paste a description instead</option>
              {visibleJobs.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}
            </select>
          </label>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="mt-3 block min-w-0 text-sm">Company
            <input value={targetCompany} onChange={(event) => setTargetCompany(event.target.value)} className={field} />
          </label>
          <label className="mt-3 block text-sm">Role
            <input value={targetRole} onChange={(event) => setTargetRole(event.target.value)} className={field} />
          </label>
          <label className="block text-sm">Location
            <input value={location} onChange={(event) => setLocation(event.target.value)} className={field} />
          </label>
          <label className="block text-sm">Employment type
            <select value={employment} onChange={(event) => setEmployment(event.target.value)} className={field}>
              <option value="">Not stated</option>
              <option value="full-time">Full-time</option>
              <option value="part-time">Part-time</option>
              <option value="contract">Contract</option>
              <option value="internship">Internship</option>
            </select>
          </label>
          <label className="block text-sm">Experience level
            <input value={experienceLevel} onChange={(event) => setExperienceLevel(event.target.value)} className={field} />
          </label>
          <label className="block text-sm">Salary or stipend
            <input value={compensation} onChange={(event) => setCompensation(event.target.value)} placeholder="As written in the posting" className={field} />
          </label>
        </div>
        <label className="mt-3 block text-sm">Application URL
          <input value={applyUrl} onChange={(event) => setApplyUrl(event.target.value)} placeholder="https://" inputMode="url" className={field} />
        </label>
        <label className="mt-3 block text-sm">Deadline
          <input value={deadline} onChange={(event) => setDeadline(event.target.value)} type="date" className={field} />
        </label>
        <label className="mt-3 block text-sm">Job description
          <textarea disabled={pending} maxLength={12000} value={jd} onChange={(event) => { setJd(event.target.value); setResult(null); }} rows={5} placeholder="Paste the job requirements here…" className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
        </label>
        <p className="mt-1 text-[13px] text-muted">Paste works even when the application link cannot be opened.</p>
        <label className="mt-3 block min-w-0 max-w-full text-sm">Job description file
          <input aria-label="Job description file" type="file" accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={readingJob || pending} className="mt-1 block w-full min-w-0 max-w-full text-sm" onChange={(event) => { void readJobFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
        </label>
        {jobFileNote ? <p className="mt-2 text-[13px] text-muted" role="status">{jobFileNote}</p> : null}
        <label className="mt-3 flex items-start gap-2 text-sm text-muted">
          <input className="mt-1" disabled={pending} type="checkbox" checked={assist} onChange={(event) => { setAssist(event.target.checked); setResult(null); }} />
          Allow AI tailoring using my resume summary, highlights and this job description. Leave unchecked for local tailoring.
        </label>
        {assist && <ProviderChoice value={provider} change={setProvider} disabled={pending} />}
        <Button type="button" className="mt-4 w-full" loading={pending} disabled={!hasEvidence || jd.trim().length < 40} onClick={score}>
          Analyze resume
        </Button>
        {!hasEvidence || jd.trim().length < 40 ? <p className="mt-2 text-[13px] text-muted">{!hasEvidence ? "Import a resume with skills or experience first." : "Enter at least 40 characters in the job description."}</p> : null}
        {result?.error ? <p className="mt-3 text-sm text-stale" role="alert">{result.error}</p> : null}
        {savedNote ? <p className="mt-3 text-sm text-muted" role="status">{savedNote}</p> : null}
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
          {result && !result.error ? "This score counts each stated requirement once. Repeating a keyword does not raise it. It is not an employer ATS score." : "Analyze your resume to see matching keywords, gaps and suggested edits."}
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
            {result.report ? (
              <CareerInsights
                report={result.report}
                resume={preview}
                versions={localVersions}
                jobs={jobs.map((job) => ({ id: job.id, title: job.title, company: job.company, description: jobText(job) }))}
                company={targetCompany}
                role={targetRole}
                description={jd}
                applyUrl={applyUrl}
                deadline={deadline}
                reminders={reminders}
              />
            ) : null}
            {hasResume ? <ResumeDraft resume={preview} jd={jd} summary={result.tailored_summary} bullets={result.bullets} /> : null}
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

      <section className="min-w-0 rounded-2xl border border-rule bg-card p-5 lg:col-span-2">
        <h2 className="text-lg font-bold">Analysis history</h2>
        {history.length ? (
          <ul className="mt-3 divide-y divide-rule border border-rule">
            {history.map((analysis) => (
              <li key={analysis.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="text-sm text-ink">{analysis.role || "Untitled role"} · {analysis.company || "No company"} · {analysis.score}/100 · {analysis.createdAt.slice(0, 10)}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => restore(analysis)}>Open</Button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted">No saved analyses yet. A completed comparison is stored on your account.</p>}
      </section>
    </div>
  );
}

function Step({ children }: { children: string }) {
  return <span className="inline-grid size-8 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary">{children}</span>;
}
