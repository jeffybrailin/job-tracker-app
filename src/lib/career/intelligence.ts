import { assessCompatibility, learningResource, statedDeadline, type CompatibilityReport } from "../ats/compatibility.ts";
import { safeApplyUrl } from "../application-status.ts";
import type { ParsedResume } from "@/lib/types/database";

export type NormalizedTarget = {
  source: "catalog" | "external";
  company: string;
  title: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  compensation: string;
  applyUrl: string;
  deadline: string;
  description: string;
};

const EMPLOYMENT = new Set(["", "full-time", "part-time", "contract", "internship", "not stated"]);

export function normalizeTarget(input: {
  source: "catalog" | "external";
  company?: string;
  title?: string;
  location?: string;
  employmentType?: string;
  experienceLevel?: string;
  compensation?: string;
  applyUrl?: string;
  deadline?: string;
  description?: string;
}): { target: NormalizedTarget } | { error: string } {
  const company = clean(input.company, 120);
  const title = clean(input.title, 160);
  const description = clean(input.description, 12000);
  if (!company) return { error: "Enter the company name." };
  if (!title) return { error: "Enter the job title." };
  if (description.length < 40) return { error: "Paste at least a few lines of the job description." };
  const applyUrl = clean(input.applyUrl, 400);
  if (applyUrl && !safeApplyUrl(applyUrl)) return { error: "The application link must be an https URL." };
  const deadline = clean(input.deadline, 10);
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return { error: "Enter the deadline as YYYY-MM-DD, or leave it blank." };
  const employmentType = clean(input.employmentType, 40).toLowerCase();
  return {
    target: {
      source: input.source,
      company,
      title,
      location: clean(input.location, 120),
      employmentType: EMPLOYMENT.has(employmentType) ? employmentType : "",
      experienceLevel: clean(input.experienceLevel, 80),
      compensation: clean(input.compensation, 80),
      applyUrl: applyUrl ? safeApplyUrl(applyUrl) ?? "" : "",
      deadline: deadline || statedDeadline(description) || "",
      description,
    },
  };
}

export function interviewPrompts(company: string, title: string, report: CompatibilityReport) {
  const focus = [...report.requirements.filter((item) => item.priority === "required").slice(0, 4)];
  const prompts: { kind: "technical" | "hr" | "behavioural"; prompt: string; basis: string }[] = focus.map((item) => ({
    kind: "technical",
    prompt: item.match === "missing"
      ? `The description requires ${item.term}. Answer from your resume, or say that the resume does not show it.`
      : `Describe work you have already done with ${item.term} for ${title || "this role"}.`,
    basis: item.jobEvidence,
  }));
  if (company && title) {
    prompts.push({
      kind: "hr",
      prompt: `Why ${title} at ${company}? Use only the roles and projects on your resume.`,
      basis: "The company and title you entered.",
    });
  }
  const highlight = report.requirements.find((item) => item.match === "exact" && item.resumeEvidence === "experience");
  if (highlight) {
    prompts.push({
      kind: "behavioural",
      prompt: `Walk through the experience bullet that mentions ${highlight.term}. What was your part, and what did you not do?`,
      basis: highlight.jobEvidence,
    });
  }
  return prompts.slice(0, 6);
}

export function skillRoadmap(report: CompatibilityReport) {
  const missing = (priority: CompatibilityReport["requirements"][number]["priority"]) =>
    report.requirements.filter((item) => item.match === "missing" && item.priority === priority).slice(0, 3);
  const stage = (label: string, items: CompatibilityReport["requirements"]) => ({
    label,
    items: items.map((item) => ({
      term: item.term,
      resource: learningResource(item.term),
      note: item.jobEvidence,
    })),
  });
  return [
    stage("Start here", missing("required")),
    stage("Then", missing("preferred")),
    stage("Later, if the description mentioned it", missing("mentioned")),
  ].filter((item) => item.items.length);
}

export function compareTargets(resume: ParsedResume, targets: { id: string; title: string; company: string; description: string }[]) {
  return targets.slice(0, 4).map((target) => {
    const report = assessCompatibility(target.description, resume, target.title);
    return {
      id: target.id,
      title: target.title,
      company: target.company,
      score: report.overall,
      missing: report.missing.slice(0, 6),
    };
  });
}

export function listedCompanies(names: string[]) {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right));
}

export function rememberExternalJob<T extends { company: string; title: string }>(jobs: T[], next: T) {
  const key = (job: T) => `${job.company.trim().toLowerCase()}|${job.title.trim().toLowerCase()}`;
  return [next, ...jobs.filter((job) => key(job) !== key(next))].slice(0, 8);
}

function clean(value: string | undefined, max: number) {
  return (value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}
