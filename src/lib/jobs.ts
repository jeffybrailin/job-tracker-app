import type { Job } from "@/lib/types/database";
import { parseFreshness } from "@/lib/records";

export const ROLE_CATEGORIES = [
  "Software Engineering",
  "Frontend / Full-Stack",
  "Backend / Cloud",
  "Data / AI / ML",
  "DevOps / SRE",
  "Product / Design",
  "Cybersecurity",
  "QA / Testing",
  "IT Support / Operations",
] as const;

export const EXPERIENCE_BANDS = [
  "Fresher / 0-1 yr",
  "1-3 yrs",
  "3-5 yrs",
  "5+ yrs",
  "Not stated",
] as const;

export const INDIA_CITIES = [
  "Bengaluru",
  "Chennai",
  "Hyderabad",
  "Pune",
  "Mumbai",
  "Delhi NCR",
  "Coimbatore",
  "Kochi",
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
  "SmartRecruiters",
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
      typeof row.description_snippet === "string" ? plainSnippet(row.description_snippet) : null,
    posted_at: String(row.posted_at ?? ""),
    is_stale: Boolean(row.is_stale),
    created_at: String(row.created_at ?? ""),
    role_category: String(row.role_category ?? "Not stated"),
    experience_band: String(row.experience_band ?? "0-2 yrs"),
    city: String(row.city ?? "Remote India"),
    company_type: String(row.company_type ?? "Startup"),
    source_portal: String(row.source_portal ?? "Direct Career Portal"),
    freshness_status: parseFreshness(row.freshness_status),
    opportunity_type: String(row.opportunity_type ?? "job"),
    country: textOrNull(row.country),
    work_arrangement: textOrNull(row.work_arrangement),
    remote_eligibility: textOrNull(row.remote_eligibility),
    eligibility_for_india: textOrNull(row.eligibility_for_india),
    education_level: textOrNull(row.education_level),
    published_at: textOrNull(row.published_at),
    discovered_at: textOrNull(row.discovered_at),
    last_verified_at: textOrNull(row.last_verified_at),
    application_deadline: textOrNull(row.application_deadline),
    duration_text: textOrNull(row.duration_text),
    funding_details: textOrNull(row.funding_details),
    compensation_type: textOrNull(row.compensation_type),
    stipend_min: numberOrNull(row.stipend_min),
    stipend_max: numberOrNull(row.stipend_max),
    compensation_currency: textOrNull(row.compensation_currency),
    listing_status: String(row.listing_status ?? "unverified"),
    verification_status: String(row.verification_status ?? "unverified"),
    research_fields: stringList(row.research_fields),
    required_skills: stringList(row.required_skills),
    required_documents: stringList(row.required_documents),
    official_source_url: textOrNull(row.official_source_url),
    deadline_timezone: textOrNull(row.deadline_timezone),
    travel_support: textOrNull(row.travel_support),
    accommodation_support: textOrNull(row.accommodation_support),
    visa_support: textOrNull(row.visa_support),
    compensation_period: textOrNull(row.compensation_period),
    eligible_countries: stringList(row.eligible_countries),
    deadline_state: deadlineState(row.field_provenance),
    deadline_conflict: provenanceText(row.field_provenance, "deadline_conflict"),
    organization_type: textOrNull(row.organization_type),
    organization_id: textOrNull(row.organization_id),
    program_start_date: textOrNull(row.program_start_date),
    availability_state: textOrNull(row.availability_state),
    link_health: textOrNull(row.link_health),
    health_checked_at: textOrNull(row.health_checked_at),
    health_http_status: numberOrNull(row.health_http_status),
    health_final_url: textOrNull(row.health_final_url),
    health_method: textOrNull(row.health_method),
    health_confidence: textOrNull(row.health_confidence),
    health_evidence: textOrNull(row.health_evidence),
    health_failure: textOrNull(row.health_failure),
  };
}

function deadlineState(value: unknown) {
  return provenanceText(value, "deadline_state");
}

function provenanceText(value: unknown, key: string) {
  if (!value || typeof value !== "object") return null;
  const text = (value as Record<string, unknown>)[key];
  return typeof text === "string" && text.trim() ? text : null;
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function numberOrNull(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function plainSnippet(value: string) {
  const decoded = value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
  return decoded.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 700);
}

export function timingLabel(job: Pick<Job, "published_at" | "posted_at" | "discovered_at" | "created_at">, now: number) {
  if (job.published_at) {
    return `Published ${postedLabel(job.published_at, now).replace(/^Posted /, "")}`;
  }
  const posted = Date.parse(job.posted_at);
  const discovered = Date.parse(job.discovered_at || job.created_at);
  if (!Number.isNaN(posted) && !Number.isNaN(discovered) && Math.abs(posted - discovered) < 5 * 60 * 1000) {
    return `First stored ${postedLabel(job.discovered_at || job.created_at, now).replace(/^Posted /, "")}`;
  }
  return `Source date ${postedLabel(job.posted_at, now).replace(/^Posted /, "")}`;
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
  if (portal === "Greenhouse ATS" || portal === "Lever ATS" || portal === "Ashby ATS" || portal === "SmartRecruiters") {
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
      job.source_portal === "Ashby ATS" ||
      job.source_portal === "SmartRecruiters"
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

export { alertReason, jobMatchesPreferences } from "@/lib/records";
