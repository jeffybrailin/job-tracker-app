import type {
  AlertPreferences,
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

  return {
    summary: text(source.summary),
    skills: stringList(source.skills),
    experience,
    education,
    projects,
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
  return {
    roles: stringList(source.roles),
    experience: stringList(source.experience),
    locations: stringList(source.locations),
    enabled: source.enabled !== false,
  };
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
