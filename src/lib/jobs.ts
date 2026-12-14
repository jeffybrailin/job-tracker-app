import type { AlertPreferences, Job } from "@/lib/types/database";
import { parseFreshness } from "@/lib/records";

export const ROLE_CATEGORIES = [
  "Software Engineering",
  "Frontend / Full-Stack",
  "Backend / Cloud",
  "Data / AI / ML",
  "DevOps / SRE",
  "Product / Design",
] as const;

export const EXPERIENCE_BANDS = [
  "Fresher / 0-1 yr",
  "1-3 yrs",
  "3-5 yrs",
  "5+ yrs",
] as const;

export const INDIA_CITIES = [
  "Bengaluru",
  "Chennai",
  "Hyderabad",
  "Pune",
  "Mumbai",
  "Delhi NCR",
  "Coimbatore",
  "Remote India",
] as const;

export const SOURCE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "Direct Career Portal", label: "Direct Career Portal" },
  { value: "LinkedIn Feed", label: "LinkedIn Feed" },
  { value: "Naukri Feed", label: "Naukri Feed" },
  { value: "Top MNC", label: "Top MNC" },
  { value: "High-Growth Startup", label: "High-Growth Startup" },
] as const;

const SOURCE_PORTALS = new Set([
  "Direct Career Portal",
  "LinkedIn Feed",
  "Naukri Feed",
  "Greenhouse ATS",
  "Lever ATS",
  "Ashby ATS",
]);

export function mapJob(row: Record<string, unknown>): Job {
  return {
    id: String(row.id),
    external_id: String(row.external_id ?? ""),
    company: String(row.company ?? ""),
    title: String(row.title ?? ""),
    location: String(row.location ?? ""),
    apply_url: String(row.apply_url ?? ""),
    source_ats: String(row.source_ats ?? ""),
    description_snippet:
      typeof row.description_snippet === "string" ? row.description_snippet : null,
    posted_at: String(row.posted_at ?? ""),
    is_stale: Boolean(row.is_stale),
    created_at: String(row.created_at ?? ""),
    role_category: String(row.role_category ?? "Software Engineering"),
    experience_band: String(row.experience_band ?? "0-2 yrs"),
    city: String(row.city ?? "Remote India"),
    company_type: String(row.company_type ?? "Startup"),
    source_portal: String(row.source_portal ?? "Direct Career Portal"),
    freshness_status: parseFreshness(row.freshness_status),
  };
}

export function postedLabel(iso: string, now: number) {
  const posted = new Date(iso).getTime();
  if (Number.isNaN(posted)) {
    return "Posted date unavailable";
  }
  const hours = Math.max(1, Math.round((now - posted) / 3_600_000));
  if (hours < 24) {
    return `Posted ${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.max(1, Math.round(hours / 24));
  return `Posted ${days} day${days === 1 ? "" : "s"} ago`;
}

export function platformLabel(portal: string) {
  if (portal === "LinkedIn Feed") {
    return "LinkedIn";
  }
  if (portal === "Naukri Feed") {
    return "Naukri";
  }
  if (portal === "Greenhouse ATS" || portal === "Lever ATS" || portal === "Ashby ATS") {
    return portal.replace(" ATS", "");
  }
  return "Direct";
}

export function matchesPlatform(job: Job, platform: string) {
  if (!platform || platform === "all") {
    return true;
  }
  if (platform === "LinkedIn") {
    return job.source_portal === "LinkedIn Feed";
  }
  if (platform === "Naukri") {
    return job.source_portal === "Naukri Feed";
  }
  if (platform === "Direct Career Portal") {
    return job.source_portal === "Direct Career Portal";
  }
  if (platform === "Startup ATS") {
    return (
      job.source_portal === "Greenhouse ATS" ||
      job.source_portal === "Lever ATS" ||
      job.source_portal === "Ashby ATS"
    );
  }
  return true;
}

export function matchesSource(job: Job, source: string) {
  if (!source || source === "all") {
    return true;
  }
  if (SOURCE_PORTALS.has(source)) {
    return job.source_portal === source;
  }
  return job.company_type === source;
}

export function jobMatchesPreferences(job: Job, preferences: AlertPreferences, now: number) {
  if (!preferences.enabled) {
    return false;
  }
  const hasRule =
    preferences.roles.length > 0 ||
    preferences.experience.length > 0 ||
    preferences.locations.length > 0;
  if (!hasRule || job.is_stale) {
    return false;
  }
  const roleOk =
    preferences.roles.length === 0 || preferences.roles.includes(job.role_category);
  const experienceOk =
    preferences.experience.length === 0 ||
    preferences.experience.includes(job.experience_band);
  const locationOk =
    preferences.locations.length === 0 || preferences.locations.includes(job.city);
  const age = now - new Date(job.posted_at).getTime();
  const recent = age >= 0 && age <= 7 * 24 * 3_600_000;
  return roleOk && experienceOk && locationOk && recent;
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
