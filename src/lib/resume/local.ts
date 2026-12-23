import type { ParsedResume } from "@/lib/types/database";

const HEADINGS: Record<string, keyof ParsedResume> = {
  summary: "summary", "professional summary": "summary", "career objective": "summary",
  objective: "summary", profile: "summary", "about me": "summary",
  skills: "skills", "technical skills": "skills", "core skills": "skills",
  experience: "experience", "work experience": "experience", "professional experience": "experience",
  employment: "experience", internships: "experience",
  education: "education", qualifications: "education", academics: "education",
  projects: "projects", "personal projects": "projects", "academic projects": "projects",
};
const STOP = /^(?:certifications|awards|achievements|references|languages|interests|volunteering|publications|contact)(?::|$)/i;
const BULLET = /^\s*[-–—•▪·*]\s*/u;

function clean(value: string, max = 220) {
  return value.replace(BULLET, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function blocks(lines: string[]) {
  const groups: string[][] = [];
  let part: string[] = [];
  for (let line of lines) {
    line = line.trim();
    if (!line) {
      if (part.length > 0) groups.push(part);
      part = [];
    } else {
      part.push(line);
    }
  }
  if (part.length > 0) groups.push(part);
  return groups.slice(0, 12);
}

/** Extract only plainly labeled sections, without inferring a name, company, or skills. */
export function extractResumeLocally(raw: string): ParsedResume {
  const text = raw.normalize("NFKC").replace(/\r\n?/g, "\n").trim().slice(0, 24000);
  if (text.replace(/\s+/g, "").length < 25) {
    throw new Error("This PDF has very little readable text. Use a text-based PDF or add your details manually.");
  }
  const sections = { summary: [], skills: [], experience: [], education: [], projects: [] } as Record<keyof ParsedResume, string[]>;
  let section: keyof ParsedResume | null = null;
  for (const line of text.split("\n")) {
    const normalized = line.trim();
    const colon = normalized.indexOf(":");
    const prefix = (colon < 0 ? normalized : normalized.slice(0, colon)).trim().toLowerCase();
    const heading = Object.hasOwn(HEADINGS, prefix) ? HEADINGS[prefix] : null;
    if (heading) {
      section = heading;
      if (sections[section].length) sections[section].push("");
      if (colon >= 0 && normalized.slice(colon + 1).trim()) sections[section].push(normalized.slice(colon + 1));
    } else if (STOP.test(normalized)) {
      section = null;
    } else if (section) {
      sections[section].push(line);
    }
  }
  const seen = new Set<string>();
  const skills = sections.skills.flatMap((line) => line.split(/[,;•|]/u)).map((s) => clean(s, 90)).filter((value) => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 45);
  const out: ParsedResume = {
    summary: clean(sections.summary.join(" "), 1800),
    skills,
    experience: blocks(sections.experience).map(([first, ...rest]) => {
      const [role, company = ""] = clean(first).split(/\s+(?:[|@]|at)\s+/i, 2);
      return { role, company, duration: "", highlights: rest.map((line) => clean(line, 480)).filter(Boolean).slice(0, 10) };
    }),
    education: blocks(sections.education).map(([degree, ...rest]) => ({ degree: clean(degree), institution: clean(rest.join(" ")), year: "" })),
    projects: blocks(sections.projects).map(([name, ...rest]) => ({ name: clean(name), tech_stack: [], description: clean(rest.join(" "), 1200) })),
  };
  if (!out.summary && !out.skills.length && !out.experience.length && !out.education.length && !out.projects.length) {
    throw new Error("No labeled resume sections were found. Use headings like Skills or Experience, or edit the resume cards manually.");
  }
  return out;
}
