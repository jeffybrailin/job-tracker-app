import type { ParsedResume, ResumeVersion } from "../types/database.ts";

const STOP = new Set(
  "and the for with you your our are this that from will have has job role team work years year using ability strong experience including across their they into about such than who not but can may all any per via its also more most other than within without skills skill required preferred requirement requirements responsibilities responsibility candidate looking join must good knowledge plus nice bonus essential minimum qualifications qualification".split(" "),
);

const LEXICON = new Set(
  "python python3 java javascript typescript sql postgres postgresql mysql mongodb redis react angular vue node nodejs node.js docker kubernetes aws azure gcp linux git html css graphql django flask fastapi restapi spring kotlin swift rust golang scala php ruby terraform ansible jenkins spark hadoop pandas numpy pytorch tensorflow keras figma selenium qa cybersecurity vlsi verilog embedded fpga asic devops elasticsearch kafka tableau snowflake bigquery sap salesforce jira agile scrum excel powerbi nextjs next.js express cissp bachelor master phd btech mtech".split(" "),
);

const ALIAS = new Map<string, string>([
  ["js", "javascript"],
  ["ts", "typescript"],
  ["python3", "python"],
  ["nodejs", "node.js"],
  ["node", "node.js"],
  ["postgres", "postgresql"],
  ["k8s", "kubernetes"],
  ["cpp", "c++"],
  ["csharp", "c#"],
  ["nextjs", "next.js"],
  ["powerbi", "power bi"],
]);

const RESOURCES: Record<string, string> = {
  python: "https://docs.python.org/3/tutorial/",
  sql: "https://www.postgresql.org/docs/current/tutorial.html",
  javascript: "https://developer.mozilla.org/en-US/docs/Web/JavaScript",
  typescript: "https://www.typescriptlang.org/docs/",
  react: "https://react.dev/learn",
  "node.js": "https://nodejs.org/en/learn",
  docker: "https://docs.docker.com/get-started/",
  kubernetes: "https://kubernetes.io/docs/tutorials/",
  aws: "https://docs.aws.amazon.com/",
  git: "https://git-scm.com/doc",
  linux: "https://www.kernel.org/doc/html/latest/",
  java: "https://docs.oracle.com/javase/tutorial/",
};

export type RequirementPriority = "required" | "preferred" | "mentioned";
export type MatchKind = "exact" | "partial" | "missing";

export type RequirementMatch = {
  term: string;
  priority: RequirementPriority;
  match: MatchKind;
  jobEvidence: string;
  resumeEvidence: string;
};

export type CategoryScore = {
  id: string;
  label: string;
  score: number | null;
  weight: number;
  note: string;
};

export type ResumeSuggestion = {
  action: string;
  limit: string;
  jobEvidence: string;
  resumeEvidence: string;
};

export type CompatibilityReport = {
  overall: number;
  categories: CategoryScore[];
  requirements: RequirementMatch[];
  matched: string[];
  partial: string[];
  missing: string[];
  suggestions: ResumeSuggestion[];
  methodology: string;
  limitations: string[];
  confidence: number;
};

const METHODOLOGY =
  "The score is a weighted share of stated requirements found in the resume. Exact tokens count fully. A listed synonym counts as a partial match. Repeated words do not add points. Categories with no statement in the job are left out and the remaining weights are rescaled.";

const LIMITATIONS = [
  "This is not an employer ATS score and it has not been validated against hiring systems.",
  "Years of experience, salary, and sponsorship are not inferred.",
  "The synonym list is small. An unlisted equivalent can show as missing.",
  "A match only means the same word appears. It does not prove the claim.",
  "Keyword repetition does not raise the score.",
];

function tokens(value: string) {
  return (value.toLowerCase().replace(/\brest(?:ful)?[ -]+apis?\b/g, "restapi").match(/[a-z][a-z0-9+.#-]{1,}/g) ?? []).map((token) => token.replace(/\.+$/, "")).filter((token) => !STOP.has(token));
}

function canonical(token: string) {
  return ALIAS.get(token) ?? token;
}

function surface(token: string) {
  if (token === "c++" || token === "c#") return token;
  if (token === "node.js" || token === "next.js") return token;
  return token;
}

function resumeEvidence(resume: ParsedResume) {
  const slots: { token: string; where: string }[] = [];
  const push = (text: string, where: string) => {
    for (const token of new Set(tokens(text))) slots.push({ token: canonical(token), where });
  };
  push(resume.summary, "summary");
  for (const skill of resume.skills) push(skill, "skills");
  for (const job of resume.experience) {
    push(job.role, "experience");
    for (const line of job.highlights) push(line, "experience");
  }
  for (const project of resume.projects) {
    push([project.name, project.tech_stack.join(" "), project.description].join(" "), "projects");
  }
  for (const item of resume.education) push([item.degree, item.institution, item.year].join(" "), "education");
  for (const item of resume.certifications ?? []) push(item, "certifications");
  for (const item of resume.achievements ?? []) push(item, "achievements");
  return slots;
}

function linePriority(line: string): RequirementPriority {
  if (/required|must have|requirements|essential|minimum qualification/i.test(line)) return "required";
  if (/preferred|nice to have|plus|bonus/i.test(line)) return "preferred";
  return "mentioned";
}

export function jobRequirements(jd: string) {
  const found = new Map<string, { priority: RequirementPriority; evidence: string }>();
  for (const rawLine of jd.split(/\n+|[.!?;]\s+|,\s+(?=(?:required|preferred|bonus|nice to have)\b)/i)) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const priority = linePriority(line);
    for (const token of new Set(tokens(line))) {
      const term = canonical(token);
      if (!LEXICON.has(token) && !LEXICON.has(term) && !ALIAS.has(token)) continue;
      const current = found.get(term);
      if (!current || rank(priority) > rank(current.priority)) found.set(term, { priority, evidence: line.length <= 280 ? line : line.slice(Math.max(0, line.toLowerCase().indexOf(token) - 120)).slice(0, 280) });
    }
  }
  return [...found.entries()].map(([term, row]) => ({ term: surface(term), priority: row.priority, evidence: row.evidence }));
}

function rank(priority: RequirementPriority) {
  return priority === "required" ? 3 : priority === "preferred" ? 2 : 1;
}

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function hasResumeEvidence(resume: ParsedResume) {
  return Boolean(
    resume.summary.trim()
    || resume.skills.length
    || resume.experience.length
    || resume.projects.length
    || resume.education.length
    || (resume.certifications ?? []).length
    || (resume.achievements ?? []).length,
  );
}

export function assessCompatibility(jd: string, resume: ParsedResume, roleTitle = ""): CompatibilityReport {
  const described = [roleTitle, jd].filter((part) => part.trim()).join("\n");
  const evidence = resumeEvidence(resume);
  const requirements = jobRequirements(described).map((item) => {
    const term = canonical(item.term);
    const match = matchKind(resume, item.term);
    return {
      term: item.term,
      priority: item.priority,
      match,
      jobEvidence: item.evidence,
      resumeEvidence: match === "missing" ? "" : bestWhere(evidence, term),
    };
  });

  const matched = requirements.filter((item) => item.match === "exact").map((item) => item.term);
  const partial = requirements.filter((item) => item.match === "partial").map((item) => item.term);
  const missing = requirements.filter((item) => item.match === "missing").map((item) => item.term);
  const confidence = parsingConfidence(resume);
  const categories = categoryScores(described, resume, requirements, confidence);
  const active = categories.filter((item) => item.score !== null);
  const weight = active.reduce((sum, item) => sum + item.weight, 0);
  const overall = !hasResumeEvidence(resume) || weight === 0
    ? 0
    : clamp(active.reduce((sum, item) => sum + (item.score ?? 0) * item.weight, 0) / weight);

  return {
    overall,
    categories,
    requirements,
    matched,
    partial,
    missing,
    suggestions: suggestions(requirements, resume),
    methodology: METHODOLOGY,
    limitations: LIMITATIONS,
    confidence,
  };
}

function rawTokens(resume: ParsedResume) {
  return new Set(tokens([
    resume.summary,
    ...resume.skills,
    ...resume.experience.flatMap((item) => [item.role, ...item.highlights]),
    ...resume.projects.flatMap((item) => [item.name, item.description, ...item.tech_stack]),
    ...resume.education.flatMap((item) => [item.degree, item.institution]),
    ...(resume.certifications ?? []),
    ...(resume.achievements ?? []),
  ].join("\n")));
}

function matchKind(resume: ParsedResume, term: string): MatchKind {
  const raw = rawTokens(resume);
  const key = canonical(term);
  if (raw.has(key) || raw.has(term.toLowerCase())) return "exact";
  if ([...raw].some((token) => canonical(token) === key)) return "partial";
  return "missing";
}

function bestWhere(slots: { token: string; where: string }[], term: string) {
  const places = new Set(slots.filter((slot) => slot.token === term).map((slot) => slot.where));
  for (const place of ["experience", "projects", "achievements", "certifications", "education", "skills", "summary"]) {
    if (places.has(place)) return place;
  }
  return "";
}

function parsingConfidence(resume: ParsedResume) {
  const parts = [resume.summary.trim(), resume.skills.length, resume.experience.length, resume.education.length].filter(Boolean).length;
  if (parts >= 3) return 100;
  if (parts === 2) return 70;
  if (parts === 1) return 40;
  return hasResumeEvidence(resume) ? 15 : 0;
}

function coverage(items: RequirementMatch[], priorities: RequirementPriority[]) {
  const scoped = items.filter((item) => priorities.includes(item.priority));
  if (!scoped.length) return null;
  const points = scoped.reduce((sum, item) => sum + (item.match === "exact" ? 1 : item.match === "partial" ? 0.5 : 0), 0);
  return clamp((points / scoped.length) * 100);
}

function categoryScores(jd: string, resume: ParsedResume, requirements: RequirementMatch[], confidence: number): CategoryScore[] {
  const required = coverage(requirements, ["required"]);
  const preferred = coverage(requirements, ["preferred", "mentioned"]);
  const titleTokens = tokens(jd.split("\n")[0] ?? "");
  const roleTokens = new Set(resume.experience.flatMap((item) => tokens(item.role)));
  const titleOverlap = titleTokens.filter((token) => LEXICON.has(canonical(token)) || LEXICON.has(token));
  const title = titleOverlap.length
    ? clamp((titleOverlap.filter((token) => roleTokens.has(canonical(token)) || roleTokens.has(token)).length / titleOverlap.length) * 100)
    : null;
  const experienceTerms = requirements.filter((item) => item.priority === "required");
  const experience = experienceTerms.length
    ? clamp((experienceTerms.filter((item) => item.match !== "missing" && item.resumeEvidence === "experience").length / experienceTerms.length) * 100)
    : null;
  const asksEducation = /bachelor|master|degree|b\.?\s?tech|m\.?\s?tech|phd|graduate/i.test(jd);
  const education = asksEducation ? (resume.education.some((item) => item.degree.trim() || item.institution.trim()) ? 100 : 0) : null;
  const asksCertificate = /certification|certified|certificate/i.test(jd);
  const certifications = asksCertificate ? ((resume.certifications ?? []).some((item) => item.trim()) ? 100 : 0) : null;
  const projectHits = requirements.filter((item) => item.priority !== "mentioned" && item.resumeEvidence === "projects");
  const projectBase = requirements.filter((item) => item.priority !== "mentioned");
  const projects = projectBase.length && (resume.projects.length || (resume.achievements ?? []).length)
    ? clamp((projectHits.length / projectBase.length) * 100)
    : null;
  const bullets = resume.experience.some((item) => item.highlights.some((line) => line.trim()));
  const crowded = resume.skills.length > 40;
  const formatting = clamp((bullets ? 40 : 0) + (resume.skills.length && resume.experience.length ? 40 : 0) + (crowded ? 0 : 20));
  return [
    { id: "required", label: "Required skills", score: required, weight: 30, note: required === null ? "No required skill was stated." : "Exact matches count once. Synonyms count half. Repeats add nothing." },
    { id: "preferred", label: "Preferred and mentioned skills", score: preferred, weight: 10, note: preferred === null ? "No other catalogued skill was stated." : "Preferred lines outweigh a passing mention." },
    { id: "title", label: "Title relevance", score: title, weight: 10, note: title === null ? "The opening line has no catalogued skill to compare with a role title." : "Compared with role titles already on the resume." },
    { id: "experience", label: "Experience evidence", score: experience, weight: 15, note: experience === null ? "No required skill was stated." : "A required skill counts here only when an experience line states it." },
    { id: "education", label: "Education", score: education, weight: 8, note: education === null ? "The description does not state an education requirement." : "A stated degree line is enough. The year is not guessed." },
    { id: "certifications", label: "Certifications", score: certifications, weight: 7, note: certifications === null ? "The description does not ask for a certification." : "Only certifications written on the resume count." },
    { id: "projects", label: "Projects and achievements", score: projects, weight: 10, note: projects === null ? "No project or achievement text is available to compare." : "Project text is separate from the skills list." },
    { id: "formatting", label: "Formatting", score: formatting, weight: 5, note: crowded ? "More than 40 skills does not raise the match." : "Bullets and separate skills and experience sections are easier to read." },
    { id: "confidence", label: "Parsing confidence", score: confidence, weight: 5, note: "Confidence reflects how many labeled sections were extracted. It is not an accuracy claim." },
  ];
}

function suggestions(requirements: RequirementMatch[], resume: ParsedResume): ResumeSuggestion[] {
  const notes: ResumeSuggestion[] = [];
  for (const item of requirements) {
    if (item.match === "missing" && item.priority === "required") {
      notes.push({
        action: `Only add ${item.term} if you have used it.`,
        limit: "Nothing on this resume states it. Do not insert the word to raise the score.",
        jobEvidence: item.jobEvidence,
        resumeEvidence: "",
      });
    } else if (item.match === "partial") {
      notes.push({
        action: `The description says ${item.term}. Your resume uses a shorter form in ${item.resumeEvidence || "the text"}.`,
        limit: "Spell out a name you already use. Do not add a different skill.",
        jobEvidence: item.jobEvidence,
        resumeEvidence: item.resumeEvidence,
      });
    } else if (item.match === "exact" && item.resumeEvidence === "skills") {
      const inBullet = resume.experience.some((job) => job.highlights.some((line) => tokens(line).some((token) => canonical(token) === canonical(item.term))));
      if (!inBullet) {
        notes.push({
          action: `${item.term} is in the skills list and not in an experience bullet.`,
          limit: "Use a bullet you already wrote, or leave the skill as a list item. Do not invent a project.",
          jobEvidence: item.jobEvidence,
          resumeEvidence: "skills",
        });
      }
    }
    if (notes.length >= 8) break;
  }
  return notes;
}

export function learningResource(term: string) {
  return RESOURCES[canonical(term)] ?? null;
}

export function statedDeadline(text: string) {
  const match = text.match(/\b(?:deadline|closing|apply by|due)\b[^0-9]{0,24}(20\d{2}-\d{2}-\d{2})\b/i)
    ?? text.match(/\b(20\d{2}-\d{2}-\d{2})\b[^.\n]{0,24}\b(?:deadline|closing)\b/i);
  return match?.[1] ?? null;
}

export function recommendResume(versions: ResumeVersion[], jd: string, role = "") {
  const ranked = versions.map((version) => ({ version, report: assessCompatibility(jd, version.resume, role) }));
  ranked.sort((a, b) => b.report.overall - a.report.overall || a.version.savedAt.localeCompare(b.version.savedAt));
  const [best, next] = ranked;
  if (!best) return null;
  const tie = next && next.report.overall === best.report.overall;
  return {
    id: best.version.id,
    label: best.version.label,
    score: best.report.overall,
    tie: Boolean(tie),
    reason: tie
      ? `${best.version.label} and ${next.version.label} score ${best.report.overall}. Neither is more relevant from this comparison.`
      : `${best.version.label} scores ${best.report.overall} against this description.`,
  };
}

export function compareVersions(left: ParsedResume, right: ParsedResume) {
  const set = (items: string[]) => new Set(items.map((item) => item.trim().toLowerCase()).filter(Boolean));
  const added = (from: Set<string>, to: Set<string>) => [...to].filter((item) => !from.has(item));
  const leftSkills = set(left.skills);
  const rightSkills = set(right.skills);
  return {
    summaryChanged: left.summary.trim() !== right.summary.trim(),
    skillsAdded: added(leftSkills, rightSkills),
    skillsRemoved: added(rightSkills, leftSkills),
    experienceCount: [left.experience.length, right.experience.length] as const,
  };
}
