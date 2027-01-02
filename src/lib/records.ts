import type {
  AlertPreferences,
  AlertRule,
  Job,
  FreshnessStatus,
  GitHubData,
  GitHubRepo,
  ParsedEducation,
  ParsedExperience,
  ParsedProject,
  ParsedResume,
} from "@/lib/types/database";

export const emptyResume = (): ParsedResume => ({
  summary: "",
  skills: [],
  experience: [],
  education: [],
  projects: [],
  certifications: [],
  achievements: [],
  contact: { email: "", phone: "", location: "" },
});

export const emptyGitHubData = (): GitHubData => ({
  username: "",
  name: null,
  bio: null,
  public_repos: 0,
  followers: 0,
  repos: [],
  synced_at: "",
});

export const defaultAlertPreferences = (): AlertPreferences => ({
  roles: [],
  experience: [],
  locations: [],
  enabled: true,
  rules: [],
});

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function stringList(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

export function parseResume(value: unknown): ParsedResume {
  const source = record(value);
  if (!source) {
    return emptyResume();
  }

  const experience: ParsedExperience[] = Array.isArray(source.experience)
    ? source.experience.flatMap((item) => {
        const row = record(item);
        if (!row) {
          return [];
        }
        return [
          {
            role: text(row.role),
            company: text(row.company),
            duration: text(row.duration),
            highlights: stringList(row.highlights),
          },
        ];
      })
    : [];

  const education: ParsedEducation[] = Array.isArray(source.education)
    ? source.education.flatMap((item) => {
        const row = record(item);
        if (!row) {
          return [];
        }
        return [
          {
            degree: text(row.degree),
            institution: text(row.institution),
            year: text(row.year),
          },
        ];
      })
    : [];

  const projects: ParsedProject[] = Array.isArray(source.projects)
    ? source.projects.flatMap((item) => {
        const row = record(item);
        if (!row) {
          return [];
        }
        return [
          {
            name: text(row.name),
            tech_stack: stringList(row.tech_stack),
            description: text(row.description),
          },
        ];
      })
    : [];

  const contact = record(source.contact);
  return {
    summary: text(source.summary).slice(0, 1800),
    skills: stringList(source.skills).slice(0, 45),
    experience: experience.slice(0, 12),
    education: education.slice(0, 8),
    projects: projects.slice(0, 12),
    certifications: stringList(source.certifications).slice(0, 12),
    achievements: stringList(source.achievements).slice(0, 12),
    contact: {
      email: text(contact?.email).slice(0, 120),
      phone: text(contact?.phone).slice(0, 40),
      location: text(contact?.location).slice(0, 120),
    },
  };
}

export function parseGitHubData(value: unknown): GitHubData {
  const source = record(value);
  if (!source || typeof source.username !== "string" || !source.username) {
    return emptyGitHubData();
  }

  const repos: GitHubRepo[] = Array.isArray(source.repos)
    ? source.repos.flatMap((item) => {
        const row = record(item);
        if (!row || typeof row.name !== "string") {
          return [];
        }
        return [
          {
            name: row.name,
            description: text(row.description),
            language: typeof row.language === "string" ? row.language : null,
            stars: typeof row.stars === "number" ? row.stars : 0,
            homepage: typeof row.homepage === "string" ? row.homepage : null,
            pushed_at: typeof row.pushed_at === "string" ? row.pushed_at : null,
            html_url: text(row.html_url),
          },
        ];
      })
    : [];

  return {
    username: source.username,
    name: typeof source.name === "string" ? source.name : null,
    bio: typeof source.bio === "string" ? source.bio : null,
    public_repos: typeof source.public_repos === "number" ? source.public_repos : 0,
    followers: typeof source.followers === "number" ? source.followers : 0,
    repos,
    synced_at: text(source.synced_at),
  };
}

export function parseAlertPreferences(value: unknown): AlertPreferences {
  const source = record(value);
  if (!source) {
    return defaultAlertPreferences();
  }
  const legacy = {
    roles: stringList(source.roles),
    experience: stringList(source.experience),
    locations: stringList(source.locations),
    enabled: source.enabled !== false,
  };
  const parsedRules = Array.isArray(source.rules)
    ? source.rules.map(parseAlertRule).filter((rule): rule is AlertRule => rule !== null)
    : [];
  const rules =
    parsedRules.length > 0
      ? parsedRules
      : legacy.roles.length || legacy.experience.length || legacy.locations.length
        ? [
            {
              id: "primary",
              name: "Job alerts",
              roles: legacy.roles,
              experience: legacy.experience,
              locations: legacy.locations,
              categories: [],
              paused: !legacy.enabled,
            },
          ]
        : [];
  return normalizeAlertPreferences(rules);
}

export function normalizeAlertPreferences(rules: AlertRule[]): AlertPreferences {
  const active = rules.filter((rule) => !rule.paused);
  return {
    roles: unique(active.flatMap((rule) => rule.roles)),
    experience: unique(active.flatMap((rule) => rule.experience)),
    locations: unique(active.flatMap((rule) => rule.locations)),
    enabled: active.length > 0,
    rules,
  };
}

export function upsertAlertRule(rules: AlertRule[], next: AlertRule) {
  const index = rules.findIndex((rule) => rule.id === next.id);
  const copy = rules.slice();
  if (index === -1) {
    copy.push(next);
  } else {
    copy[index] = next;
  }
  return normalizeAlertPreferences(copy);
}

export function setAlertRulePaused(rules: AlertRule[], id: string, paused: boolean) {
  return normalizeAlertPreferences(rules.map((rule) => (rule.id === id ? { ...rule, paused } : rule)));
}

export function deleteAlertRule(rules: AlertRule[], id: string) {
  return normalizeAlertPreferences(rules.filter((rule) => rule.id !== id));
}

export function jobMatchesPreferences(job: Job, preferences: AlertPreferences, now: number) {
  if (job.is_stale) {
    return false;
  }
  const age = now - new Date(job.posted_at).getTime();
  const recent = age >= 0 && age <= 7 * 24 * 3_600_000;
  if (!recent) {
    return false;
  }
  const rules = preferences.rules.filter((rule) => !rule.paused);
  const active =
    rules.length > 0
      ? rules
      : preferences.enabled
        ? [
            {
              id: "legacy",
              name: "Job alerts",
              roles: preferences.roles,
              experience: preferences.experience,
              locations: preferences.locations,
              categories: [],
              paused: false,
            },
          ]
        : [];
  return active.some((rule) => ruleMatches(job, rule));
}

function ruleMatches(
  job: Job,
  rule: { roles: string[]; experience: string[]; locations: string[]; categories?: string[] },
) {
  const categories = rule.categories ?? [];
  const hasRule = rule.roles.length > 0 || rule.experience.length > 0 || rule.locations.length > 0 || categories.length > 0;
  if (!hasRule) {
    return false;
  }
  const roleOk = rule.roles.length === 0 || rule.roles.includes(job.role_category);
  const experienceOk = rule.experience.length === 0 || rule.experience.includes(job.experience_band);
  const locationOk = rule.locations.length === 0 || rule.locations.includes(job.city);
  const categoryOk = categories.length === 0 || categories.includes(job.opportunity_type);
  return roleOk && experienceOk && locationOk && categoryOk;
}

export function alertPayload(userId: string, jobs: { id: string; reason: string }[]) {
  const seen = new Set<string>();
  const rows = [];
  for (const job of jobs) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    rows.push({ user_id: userId, job_id: job.id, matched_reason: job.reason, is_read: false });
  }
  return rows;
}

export function alertReason(job: Job, preferences: AlertPreferences) {
  const parts = [
    preferences.roles.includes(job.role_category) ? job.role_category : "",
    preferences.experience.includes(job.experience_band) ? job.experience_band : "",
    preferences.locations.includes(job.city) ? job.city : "",
  ].filter(Boolean);
  return parts.length > 0
    ? `Matches your alert for ${parts.join(", ")}.`
    : "Matches your India alert rule.";
}

function parseAlertRule(value: unknown): AlertRule | null {
  const source = record(value);
  if (!source || typeof source.id !== "string" || !source.id.trim()) {
    return null;
  }
  const name = typeof source.name === "string" ? source.name.trim().slice(0, 80) : "";
  return {
    id: source.id.slice(0, 80),
    name: name || "Job alert",
    roles: stringList(source.roles),
    experience: stringList(source.experience),
    locations: stringList(source.locations),
    categories: stringList(source.categories),
    paused: source.paused === true,
  };
}

function unique(values: string[]) {
  return [...new Set(values)];
}

const FRESHNESS: FreshnessStatus[] = [
  "New (<24h)",
  "Fresh (<7d)",
  "Aging (7-30d)",
  "Stale (>30d)",
];

export function parseFreshness(value: unknown): FreshnessStatus {
  if (typeof value === "string" && FRESHNESS.includes(value as FreshnessStatus)) {
    return value as FreshnessStatus;
  }
  return "Fresh (<7d)";
}

export function githubUsernameFromLink(value: string) {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed) {
    return null;
  }

  const withProtocol = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withProtocol);
    if (url.hostname === "github.com" || url.hostname === "www.github.com") {
      const segment = url.pathname.split("/").filter(Boolean)[0];
      return segment && isGithubLogin(segment) ? segment : null;
    }
  } catch {
    // A bare login never parses as a URL with a github host.
  }

  return isGithubLogin(trimmed) ? trimmed : null;
}

function isGithubLogin(value: string) {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(value);
}
