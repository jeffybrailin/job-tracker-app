import { localAtsDraft } from "./ats/score.ts";
import { classifyRecruiting } from "./mail/recruiting.ts";
import { parseResume } from "./records.ts";
import type { ParsedResume, ResumeVersion } from "./types/database.ts";

export type ProgrammeWindow = "open" | "upcoming" | "closed" | "uncertain";

export function programmeWindow(input: {
  availability: string | null;
  listingStatus: string | null;
  verificationStatus: string | null;
}): ProgrammeWindow {
  const availability = input.availability ?? "";
  const listing = input.listingStatus ?? "";
  if (["closed", "expired", "removed"].includes(listing) || ["closed", "expired"].includes(availability)) {
    return "closed";
  }
  if (listing === "upcoming" || availability === "upcoming") {
    return "upcoming";
  }
  const verifiedOpen =
    input.verificationStatus === "verified_source" &&
    (availability === "open" || availability === "closing_soon") &&
    !["closed", "expired", "removed"].includes(listing);
  return verifiedOpen ? "open" : "uncertain";
}

export function indiaEligibilityText(value: string | null) {
  if (value === "stated_open") return "The source says applicants from India can apply.";
  if (value === "stated_restricted") return "The source says applicants from India are not eligible.";
  return "Eligibility for Indian students is not stated. That is not an acceptance and not a rejection.";
}

export function citedStartup(input: { organizationType: string | null; companyType: string | null }) {
  return input.organizationType === "startup" || input.companyType === "High-Growth Startup";
}

export type StartupRow = {
  name: string;
  organizationType: string | null;
  companyType: string | null;
  industry: string | null;
  location: string | null;
  careersUrl: string | null;
  verifiedAt: string | null;
  openVacancies: number;
  fresher: number;
  internships: number;
  remote: number;
  applyLinks: string[];
};

function startupKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function dedupeStartups(rows: StartupRow[]) {
  const merged = new Map<string, StartupRow>();
  for (const row of rows) {
    if (!citedStartup(row) || !startupKey(row.name)) continue;
    const key = startupKey(row.name);
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...row, applyLinks: [...new Set(row.applyLinks)].slice(0, 3) });
      continue;
    }
    current.openVacancies += row.openVacancies;
    current.fresher += row.fresher;
    current.internships += row.internships;
    current.remote += row.remote;
    current.industry ||= row.industry;
    current.location ||= row.location;
    current.careersUrl ||= row.careersUrl;
    current.organizationType ||= row.organizationType;
    current.companyType ||= row.companyType;
    if (row.verifiedAt && (!current.verifiedAt || row.verifiedAt > current.verifiedAt)) {
      current.verifiedAt = row.verifiedAt;
    }
    current.applyLinks = [...new Set([...current.applyLinks, ...row.applyLinks])].slice(0, 3);
  }
  return [...merged.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function hiringStatus(openVacancies: number) {
  return openVacancies > 0
    ? `${openVacancies} verified open ${openVacancies === 1 ? "vacancy" : "vacancies"}.`
    : "No verified open vacancy is stored. A careers page is not treated as hiring.";
}

const APPLIED_PATH = new Set(["applied", "assessment", "interview", "offer", "rejected"]);

export function interviewConversion(statuses: string[]) {
  const considered = statuses.filter((status) => APPLIED_PATH.has(status));
  if (considered.length === 0) return null;
  const interviews = considered.filter((status) => status === "interview" || status === "offer").length;
  return {
    interviews,
    considered: considered.length,
    percent: Math.round((interviews / considered.length) * 100),
  };
}

export function outcomeCounts(statuses: string[]) {
  const counts = { saved: 0, started: 0, applied: 0, assessment: 0, interview: 0, offer: 0, rejected: 0, withdrawn: 0 };
  for (const status of statuses) {
    if (status in counts) counts[status as keyof typeof counts] += 1;
  }
  return counts;
}

export function weeklyActivity(events: string[], now: number) {
  const day = 24 * 60 * 60 * 1000;
  const start = Math.floor(now / day) * day - 6 * day;
  const buckets = Array.from({ length: 7 }, (_, index) => ({
    start: start + index * day,
    count: 0,
  }));
  for (const value of events) {
    const at = Date.parse(value);
    if (Number.isNaN(at) || at < start || at >= start + 7 * day) continue;
    const index = Math.floor((at - start) / day);
    if (buckets[index]) buckets[index].count += 1;
  }
  return buckets;
}

export function followUpSuggestion(input: {
  status: string;
  updatedAt: string;
  now: number;
  availability: string | null;
  listingStatus: string | null;
}) {
  const closed = ["closed", "expired", "removed"].includes(input.availability ?? "") || ["closed", "expired", "removed"].includes(input.listingStatus ?? "");
  if (closed && ["saved", "started", "applied"].includes(input.status)) {
    return "This listing is closed on the stored record. Do not send a follow-up unless the employer asked you to.";
  }
  if (input.status === "saved") {
    return "Still saved. Opening the official form can record Application started. It does not mark Applied.";
  }
  if (input.status === "started") {
    return "Application started, not submitted. Mark Applied only after you submit it, or after a recruitment email matches this role.";
  }
  if (input.status === "applied") {
    const updated = Date.parse(input.updatedAt);
    if (!Number.isNaN(updated) && input.now - updated > 14 * 24 * 60 * 60 * 1000) {
      return "Applied for more than 14 days with no newer status. A short follow-up is optional. Grow Track does not send it.";
    }
    return "Applied. Wait for the employer before following up.";
  }
  if (input.status === "assessment" || input.status === "interview") {
    return "Use the time in the original message. This note stays in the app and is not an email.";
  }
  return "No follow-up is suggested for this status.";
}

export function closureAlert(status: string, availability: string | null, listingStatus: string | null) {
  const closed = ["closed", "expired", "removed"].includes(availability ?? "") || ["closed", "expired", "removed"].includes(listingStatus ?? "");
  if (!closed || !["saved", "started", "applied", "assessment", "interview"].includes(status)) return null;
  return "The stored listing is closed, expired, or removed. Your application status was not changed.";
}

function identity(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function sameTrackedApplication(
  rows: { company: string; title: string }[],
  company: string,
  title: string,
) {
  const nextCompany = identity(company);
  const nextTitle = identity(title);
  if (!nextCompany || !nextTitle) return false;
  return rows.some((row) => identity(row.company) === nextCompany && identity(row.title) === nextTitle);
}

export function skillOverlap(profileSkills: string[], resumeSkills: string[]) {
  const resume = new Set(resumeSkills.map((skill) => skill.toLowerCase()));
  const shared = profileSkills.filter((skill) => resume.has(skill.toLowerCase()));
  return { profile: profileSkills.length, resume: resumeSkills.length, shared: shared.length };
}

export type CopilotAnswer = {
  title: string;
  paragraphs: string[];
  items: string[];
};

export function careerAnswer(task: string, input: {
  title?: string;
  company?: string;
  description?: string;
  deadline?: string | null;
  documents?: string[];
  resume?: ParsedResume;
  email?: string;
  status?: string;
  updatedAt?: string;
  now?: number;
  availability?: string | null;
  listingStatus?: string | null;
  internshipLines?: string[];
}): CopilotAnswer {
  const title = input.title?.trim() || "this role";
  const company = input.company?.trim() || "the employer";
  const description = input.description?.trim() || "";
  if (task === "explain_job") {
    return {
      title: "Job description",
      paragraphs: [
        description ? description.slice(0, 700) : "No job description is stored.",
        "This uses the text already stored. It does not say that you will be selected.",
      ],
      items: input.deadline ? [`Deadline stored: ${input.deadline.slice(0, 10)}. Confirm it on the official page.`] : ["No application deadline is stored."],
    };
  }
  if (task === "compare_resume" || task === "missing_skills") {
    const resume = input.resume ?? parseResume(null);
    const draft = description.length >= 40 ? localAtsDraft(description, resume, emptyGithub()) : null;
    return {
      title: task === "missing_skills" ? "Missing words" : "Resume comparison",
      paragraphs: [
        draft
          ? `Keyword overlap is ${draft.breakdown.keyword} out of 100. Experience evidence is ${draft.breakdown.experience}. Public proof is ${draft.breakdown.proof}. The combined estimate is ${draft.ats_score}.`
          : "Paste a job description of at least a few lines before comparing.",
        "The estimate uses words already on the resume. It is not an employer score, and missing words are not added to your experience.",
      ],
      items: draft?.missing_keywords.length ? draft.missing_keywords.map((word) => `${word} is in the description and not on the stored resume.`) : ["No missing keyword was found, or there was not enough text to compare."],
    };
  }
  if (task === "roadmap") {
    const resume = input.resume ?? parseResume(null);
    const missing = description.length >= 40 ? localAtsDraft(description, resume, emptyGithub()).missing_keywords.slice(0, 5) : [];
    return {
      title: "Learning notes",
      paragraphs: ["These are study notes for words in the description. Grow Track does not add them to your resume."],
      items: missing.length
        ? missing.map((word) => `Practice ${word} until you can describe work you have actually done.`)
        : ["No missing keyword is available to turn into a study note."],
    };
  }
  if (task === "interview") {
    const resume = input.resume ?? parseResume(null);
    const words = description.length >= 40 ? localAtsDraft(description, resume, emptyGithub()).missing_keywords.slice(0, 4) : [];
    return {
      title: "Practice questions",
      paragraphs: [`Practice questions for ${title} at ${company}. These are not questions from that employer.`],
      items: [
        `What part of your existing work is closest to ${title}?`,
        ...words.map((word) => `Where have you used ${word}? Use an example you can point to.`),
      ],
    };
  }
  if (task === "checklist") {
    const documents = input.documents?.filter(Boolean) ?? [];
    return {
      title: "Application checklist",
      paragraphs: [`Checklist for ${title} at ${company}. Submitting still happens on the official site.`],
      items: [
        "Open the official application page and read it yourself.",
        input.deadline ? `The stored deadline is ${input.deadline.slice(0, 10)}. Check that date on the official page.` : "No deadline is stored. Do not reuse a date from another year.",
        documents.length ? `The listing names: ${documents.join(", ")}. Saving a file here does not submit it.` : "Required documents are not stored. Treat them as unknown until the official page lists them.",
        "Mark Applied only after you submit, or after a recruitment email matches this one role.",
      ],
    };
  }
  if (task === "internships") {
    return {
      title: "Internship notes",
      paragraphs: ["These lines come from stored listings and your saved preferences. A line here is not an offer and not proof that you are eligible."],
      items: input.internshipLines?.length ? input.internshipLines : ["No stored internship was close enough to show."],
    };
  }
  if (task === "explain_email") {
    const text = input.email?.trim() || "";
    const classified = text ? classifyRecruiting(text) : null;
    return {
      title: "Recruitment email",
      paragraphs: [
        classified
          ? `${classified.action} Category: ${classified.category.replaceAll("_", " ")}. This explanation does not change an application by itself.`
          : "This text does not match a recruitment phrase Grow Track knows. It was not used to change an application.",
      ],
      items: ["A status changes only when the message matches one saved company and role, or when you confirm a review."],
    };
  }
  if (task === "next_actions") {
    return {
      title: "Next step",
      paragraphs: ["Suggested from the status you already saved. Nothing is marked Applied by this note."],
      items: [
        followUpSuggestion({
          status: input.status || "saved",
          updatedAt: input.updatedAt || new Date(input.now ?? 0).toISOString(),
          now: input.now ?? Date.now(),
          availability: input.availability ?? null,
          listingStatus: input.listingStatus ?? null,
        }),
      ],
    };
  }
  return {
    title: "Career copilot",
    paragraphs: ["Choose one of the listed tasks. Grow Track will not invent eligibility or a selection result."],
    items: [],
  };
}

const BANNED_REWRITE = /guarantee|guaranteed|you are eligible|you will be selected|you got the|the offer is yours/i;

export function acceptCopilotRewrite(value: unknown, sourceText: string) {
  if (!Array.isArray(value)) return null;
  const lines = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (lines.length === 0) return null;
  const source = sourceText.toLowerCase();
  for (const line of lines) {
    if (line.length > 500 || BANNED_REWRITE.test(line)) return null;
    if (/eligib/i.test(line) && !source.includes("eligib")) return null;
  }
  return lines;
}

function emptyGithub() {
  return { username: "", name: null, bio: null, public_repos: 0, followers: 0, repos: [], synced_at: "" };
}

export function resumeReadability(resume: ParsedResume) {
  const notes: string[] = [];
  if (!resume.summary.trim() && resume.experience.length === 0) notes.push("No summary or experience section was extracted.");
  if (resume.skills.length === 0) notes.push("No skills section was extracted.");
  if (resume.education.length === 0) notes.push("No education section was extracted.");
  const longBullets = resume.experience.flatMap((item) => item.highlights).filter((item) => item.length > 240).length;
  if (longBullets > 0) notes.push(`${longBullets} ${longBullets === 1 ? "bullet is" : "bullets are"} longer than 240 characters.`);
  if (notes.length === 0) notes.push("Labeled sections are present. This is not an employer ATS result.");
  return notes;
}

export function tailoredResumeText(resume: ParsedResume, draft?: { summary?: string; bullets?: { before: string; after: string }[] }) {
  const lines = ["Grow Track resume export", "Original extracted sections are unchanged.", ""];
  if (resume.summary.trim()) lines.push("Summary", resume.summary.trim(), "");
  if (draft?.summary?.trim() && draft.summary.trim() !== resume.summary.trim()) {
    lines.push("Draft summary", "This draft is separate from the stored summary.", draft.summary.trim(), "");
  }
  if (resume.skills.length) lines.push("Skills", resume.skills.join(", "), "");
  if (resume.experience.length) {
    lines.push("Experience");
    for (const item of resume.experience) {
      lines.push([item.role, item.company, item.duration].filter(Boolean).join(" · "));
      for (const highlight of item.highlights) lines.push(`- ${highlight}`);
    }
    lines.push("");
  }
  const known = new Set(resume.experience.flatMap((item) => item.highlights).map((item) => item.trim()));
  const drafts = (draft?.bullets ?? []).filter((item) => item.before.trim() && item.after.trim() && item.after.trim() !== item.before.trim() && known.has(item.before.trim()));
  if (drafts.length) {
    lines.push("Draft wording", "Each line quotes a stored highlight and then a separate draft. The stored highlight is not replaced.");
    for (const item of drafts) lines.push(`- Stored: ${item.before.trim()}`, `  Draft: ${item.after.trim()}`);
  }
  if (resume.education.length) {
    lines.push("", "Education");
    for (const item of resume.education) lines.push([item.degree, item.institution, item.year].filter(Boolean).join(" · "));
  }
  if (resume.certifications?.length) lines.push("", "Certifications", ...resume.certifications);
  if (resume.achievements?.length) lines.push("", "Achievements", ...resume.achievements);
  return lines.join("\n").trim();
}

export function parseResumeVersions(value: unknown): ResumeVersion[] {
  if (!Array.isArray(value)) return [];
  const versions: ResumeVersion[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim().slice(0, 40) : "";
    const label = typeof row.label === "string" ? row.label.trim().slice(0, 80) : "";
    const savedAt = typeof row.savedAt === "string" ? row.savedAt.trim().slice(0, 40) : "";
    if (!id || !label || !savedAt) continue;
    versions.push({ id, label, savedAt, resume: parseResume(row.resume) });
    if (versions.length >= 6) break;
  }
  return versions;
}

export function rememberResume(versions: ResumeVersion[], next: ResumeVersion) {
  const fingerprint = JSON.stringify(next.resume);
  if (versions.some((version) => JSON.stringify(version.resume) === fingerprint)) return versions;
  return [next, ...versions].slice(0, 6);
}

export function resumeHasContent(resume: ParsedResume) {
  return Boolean(
    resume.summary.trim()
    || resume.skills.length
    || resume.experience.length
    || resume.education.length
    || resume.projects.length
    || (resume.certifications ?? []).some((item) => item.trim())
    || (resume.achievements ?? []).some((item) => item.trim()),
  );
}
