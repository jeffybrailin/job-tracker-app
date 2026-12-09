import type { GitHubData, ParsedResume, ProfileLinks } from "@/lib/types/database";

export const emptyLinks = (): ProfileLinks => ({
  linkedin: "",
  github: "",
  leetcode: "",
  portfolio: "",
});

export function parseLinks(value: unknown): ProfileLinks {
  const links = emptyLinks();
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return links;
  }

  const record = value as Record<string, unknown>;
  (Object.keys(links) as (keyof ProfileLinks)[]).forEach((key) => {
    const entry = record[key];
    if (typeof entry === "string") {
      links[key] = entry;
    }
  });

  return links;
}

export function readLink(formData: FormData, key: keyof ProfileLinks) {
  return String(formData.get(key) ?? "").trim();
}

export function isValidProfileUrl(value: string) {
  if (!value) {
    return true;
  }

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function profileCompleteness(input: {
  full_name: string;
  headline: string;
  links: ProfileLinks;
}) {
  const checks = [
    input.full_name.trim().length > 0,
    input.headline.trim().length > 0,
    ...Object.values(input.links).map(
      (value) => value.trim().length > 0 && isValidProfileUrl(value.trim()),
    ),
  ];
  const done = checks.filter(Boolean).length;
  const total = checks.length;

  return {
    done,
    total,
    percent: Math.round((done / total) * 100),
  };
}

export function profileReadiness(input: {
  full_name: string;
  headline: string;
  links: ProfileLinks;
  github: GitHubData;
  resume: ParsedResume;
}) {
  const base = profileCompleteness(input);
  const extras = [
    input.github.repos.length > 0,
    input.resume.skills.length > 0 || input.resume.experience.length > 0,
  ];
  const done = base.done + extras.filter(Boolean).length;
  const total = base.total + extras.length;
  return {
    done,
    total,
    percent: Math.round((done / total) * 100),
  };
}
