import type { GitHubData, ParsedResume, TailoredBullet } from "@/lib/types/database";

const STOP = new Set([
  "and", "the", "for", "with", "you", "your", "our", "are", "this", "that", "from", "will",
  "have", "has", "job", "role", "team", "work", "years", "year", "using", "ability", "strong",
  "experience", "including", "across", "their", "they", "into", "about", "such", "than",
]);

export type AtsBreakdown = {
  keyword: number;
  experience: number;
  proof: number;
};

export type AtsDraft = {
  ats_score: number;
  breakdown: AtsBreakdown;
  matched_keywords: string[];
  missing_keywords: string[];
  tailored_summary: string;
  bullets: TailoredBullet[];
};

export function profileCorpus(resume: ParsedResume, github: GitHubData) {
  return [
    resume.summary,
    resume.skills.join(" "),
    resume.experience
      .map((item) => `${item.role} ${item.company} ${item.highlights.join(" ")}`)
      .join(" "),
    resume.projects.map((item) => `${item.name} ${item.tech_stack.join(" ")} ${item.description}`).join(" "),
    github.repos.map((repo) => `${repo.name} ${repo.language ?? ""} ${repo.description}`).join(" "),
  ]
    .join(" ")
    .toLowerCase();
}

export function localAtsDraft(jd: string, resume: ParsedResume, github: GitHubData): AtsDraft {
  const corpus = profileCorpus(resume, github);
  const wanted = keywords(jd);
  const present = new Set(corpus.match(/[a-z][a-z0-9+.#-]{1,}/g) ?? []);
  const matched = wanted.filter((word) => present.has(word));
  const missing = wanted.filter((word) => !present.has(word)).slice(0, 12);
  const keyword = wanted.length === 0 ? 0 : Math.round((matched.length / wanted.length) * 100);
  const experienceBase = resume.experience.some((row) => row.role.trim() || row.highlights.some((item) => item.trim())) ? 55 : 0;
  const experience = Math.min(100, experienceBase + Math.min(30, matched.length * 4));
  const proof = Math.min(
    100,
    (github.repos.length > 0 ? 45 : 0) + (resume.projects.length > 0 ? 25 : 0) + Math.min(30, matched.length * 3),
  );
  const ats = clamp(Math.round(keyword * 0.5 + experience * 0.3 + proof * 0.2));
  const supported = matched.slice(0, 6);
  const summaryBase = resume.summary.trim() || resume.experience[0]?.role || "Add a short summary that reflects your experience.";
  const tailored_summary = supported.length
    ? `${summaryBase} Relevant evidence already on the profile: ${supported.join(", ")}.`
    : summaryBase;

  const bullets = resume.experience.flatMap((item) =>
    item.highlights.filter((bullet) => bullet.trim()).slice(0, 2).map((highlight) => ({
      before: highlight,
      after: highlight,
    })),
  );

  return {
    ats_score: ats,
    breakdown: { keyword, experience, proof },
    matched_keywords: matched.slice(0, 16),
    missing_keywords: missing,
    tailored_summary,
    bullets: bullets.slice(0, 6),
  };
}

export function keywords(text: string) {
  const counts = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z0-9+.#-]{1,}/g) ?? []) {
    if (raw.length < 3 || STOP.has(raw)) {
      continue;
    }
    counts.set(raw, (counts.get(raw) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 24)
    .map(([word]) => word);
}

export function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function asStringList(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item) => String(item).trim()).filter(Boolean).slice(0, 20);
}

export function asBullets(value: unknown): TailoredBullet[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }
      const row = item as { before?: unknown; after?: unknown };
      const before = typeof row.before === "string" ? row.before.trim() : "";
      const after = typeof row.after === "string" ? row.after.trim() : "";
      if (!before && !after) {
        return null;
      }
      return { before, after };
    })
    .filter((item): item is TailoredBullet => item !== null)
    .slice(0, 8);
}
