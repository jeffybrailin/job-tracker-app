import { receiptLabel, senderDomain } from "@/lib/mail/recruiting";
import { storedRejection } from "@/lib/mail/schedule-excerpt";
import { connection } from "next/server";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { needsHistoryReview, needsSubmissionReview } from "@/lib/application-status";
import { EXPERIENCE_BANDS, mapJob } from "@/lib/jobs";
import { BOARD_PROVIDERS, IT_TITLE_EXCLUSIONS, itTitleFilter, normalizeItFamily, normalizeItLevel, normalizeProvider } from "@/lib/it-discovery";
import { discoveryWindowKind, freshnessWindow, publicationSince } from "@/lib/health";
import { followedOrgUpdates, savedClosingSoon } from "@/lib/home-queues";
import { categoryTypes, defaultCityForCategory, FUNDING_TYPES, RESEARCH_FIELD_TAGS, type ExploreCategory } from "@/lib/opportunity";
import { emptyLinks, parseLinks } from "@/lib/profile";
import { parseStudentProfile } from "@/lib/opportunity";
import {
  emptyGitHubData,
  emptyResume,
  parseAlertPreferences,
  parseGitHubData,
  parseResume,
} from "@/lib/records";
import type { ApplicationStatus, Job, Profile } from "@/lib/types/database";

const JOB_COLUMNS =
  "id, external_id, company, title, location, apply_url, source_ats, description_snippet, posted_at, is_stale, created_at, role_category, experience_band, city, company_type, source_portal, freshness_status, opportunity_type, country, work_arrangement, remote_eligibility, eligibility_for_india, education_level, published_at, discovered_at, last_verified_at, application_deadline, duration_text, funding_details, compensation_type, stipend_min, stipend_max, compensation_currency, listing_status, verification_status, research_fields, required_skills, required_documents, official_source_url, deadline_timezone, travel_support, accommodation_support, visa_support, compensation_period, eligible_countries, field_provenance, organization_type, organization_id, program_start_date, availability_state, link_health, health_checked_at, health_http_status, health_final_url, health_method, health_confidence, health_evidence, health_failure";

export async function requestTime() {
  await connection();
  return Date.now();
}

async function freshSinceIso() {
  const now = await requestTime();
  return new Date(now - 24 * 60 * 60 * 1000).toISOString();
}

// React cache is scoped to this server render, never shared between users/requests.
// The dashboard chrome and page reuse the same verified auth.getUser result.
export const requireUser = cache(async function requireUser() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }
  return { supabase, user };
});

export async function loadProfile(userId: string): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "user_id, full_name, headline, links_json, parsed_resume_json, github_data_json, alert_preferences_json, student_profile_json, created_at, updated_at",
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    return null;
  }
  return {
    user_id: data.user_id,
    full_name: data.full_name ?? "",
    headline: data.headline ?? "",
    links_json: parseLinks(data.links_json),
    parsed_resume_json: parseResume(data.parsed_resume_json),
    github_data_json: parseGitHubData(data.github_data_json),
    alert_preferences_json: parseAlertPreferences(data.alert_preferences_json),
    student_profile_json: parseStudentProfile(data.student_profile_json),
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

export function blankProfile(userId: string): Profile {
  const now = new Date(0).toISOString();
  return {
    user_id: userId,
    full_name: "",
    headline: "",
    links_json: emptyLinks(),
    parsed_resume_json: emptyResume(),
    github_data_json: emptyGitHubData(),
    alert_preferences_json: parseAlertPreferences(null),
    student_profile_json: parseStudentProfile(null),
    created_at: now,
    updated_at: now,
  };
}

export type JobSearch = {
  skipCount?: boolean;
  q?: string;
  city?: string;
  experience?: string;
  freshness?: string;
  page?: number;
  pageSize?: number;
  category?: string;
  sort?: string;
  excludeIds?: string[];
  country?: string;
  field?: string;
  funding?: string;
  eligibility?: string;
  degree?: string;
  duration?: string;
  stipend?: string;
  starts?: string;
  availability?: string;
  arrangement?: string;
  deadline?: string;
  paid?: string;
  outside?: string;
  itFamily?: string;
  itLevel?: string;
  provider?: string;
  verified?: string;
  company?: string;
  direct?: string;
};

function searchToken(value: string | undefined) {
  return (value ?? "").replace(/[%(),]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export async function searchJobs(query: JobSearch = {}) {
  const supabase = await createClient();
  const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 40));
  const page = Math.max(1, query.page ?? 1);
  const from = (page - 1) * pageSize;
  const q = searchToken(query.q);
  const category = query.category || "all";
  const city = query.city || defaultCityForCategory(category);
  let request = supabase.from("jobs").select(JOB_COLUMNS, query.skipCount ? {} : { count: "exact" }).neq("source_ats", "mail");
  if (q) {
    request = request.textSearch("search_document", q, { config: "simple", type: "websearch" });
  }
  const excludeIds = (query.excludeIds ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100);
  if (excludeIds.length > 0) {
    request = request.not("id", "in", `(${excludeIds.join(",")})`);
  }
  if (city === "india") {
    request = request.or("country.eq.India,location.ilike.%India%,city.ilike.%India%");
  } else if (city !== "all") {
    request = request.eq("city", city);
  }
  if (query.experience && (EXPERIENCE_BANDS as readonly string[]).includes(query.experience)) {
    request = request.eq("experience_band", query.experience);
  }
  if (query.country && /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(query.country)) {
    request = request.ilike("country", query.country);
  }
  if (query.field && (RESEARCH_FIELD_TAGS as readonly string[]).includes(query.field)) {
    request = request.contains("research_fields", [query.field]);
  }
  if (query.funding && (FUNDING_TYPES as readonly string[]).includes(query.funding)) {
    request = request.eq("compensation_type", query.funding);
  }
  if (query.eligibility === "not_stated") {
    request = request.is("eligibility_for_india", null);
  } else if (query.eligibility && ["stated_open", "stated_restricted", "unclear"].includes(query.eligibility)) {
    request = request.eq("eligibility_for_india", query.eligibility);
  }
  if (query.degree && /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(query.degree)) {
    request = request.ilike("education_level", `%${query.degree}%`);
  }
  if (query.duration && /^[A-Za-z0-9 -]{2,20}$/.test(query.duration)) {
    request = request.ilike("duration_text", `%${query.duration}%`);
  }
  if (query.stipend === "stated") {
    request = request.not("stipend_min", "is", null);
  }
  if (query.paid === "yes") {
    request = request.in("compensation_type", ["fully_funded", "partially_funded", "stipend_provided"]);
  }
  if (query.outside === "India") {
    request = request.not("country", "is", null).neq("country", "India");
  }
  if (query.starts && /^\d{4}$/.test(query.starts)) {
    request = request.gte("program_start_date", `${query.starts}-01-01`).lte("program_start_date", `${query.starts}-12-31`);
  }
  const provider = normalizeProvider(query.provider);
  if (provider) request = request.eq("source_ats", provider);
  const company = searchToken(query.company);
  if (company) request = request.ilike("company", `%${company}%`);
  if (query.direct === "employer") {
    request = request.in("source_ats", [
      "greenhouse", "lever", "ashby", "smartrecruiters", "workable",
      "teamtailor", "recruitee", "personio", "official_page", "jsonld", "career-site",
    ]);
  }
  if (category === "it") {
    request = request.or(itTitleFilter(normalizeItFamily(query.itFamily)));
    for (const excluded of IT_TITLE_EXCLUSIONS) request = request.not("title", "ilike", `%${excluded}%`);
    const level = normalizeItLevel(query.itLevel);
    if (level === "internship") {
      request = request.in("opportunity_type", ["internship", "research_internship", "apprenticeship"]);
    } else if (level === "entry") {
      request = request.or("experience_band.eq.Fresher / 0-1 yr,opportunity_type.eq.graduate_program");
    }
  }
  const types = categoryTypes(category as ExploreCategory);
  if (category === "summer") {
    request = request.ilike("title", "%summer%");
  } else if (category === "funded") {
    request = request.eq("compensation_type", "fully_funded");
  } else if (category === "partial") {
    request = request.eq("compensation_type", "partially_funded");
  } else if (category === "visiting") {
    request = request.or("opportunity_type.eq.visiting_program,title.ilike.%visiting%");
  } else if (category === "university") {
    request = request
      .eq("organization_type", "university")
      .in("opportunity_type", ["research_internship", "research_assistantship", "visiting_program", "fellowship", "internship"]);
  } else if (types) {
    request = request.in("opportunity_type", types);
  } else if (category === "international") {
    request = request.not("country", "is", null).neq("country", "India");
  } else if (category === "remote") {
    request = request.eq("remote_eligibility", "india");
  } else if (category === "startups") {
    request = request.eq("company_type", "High-Growth Startup").eq("is_stale", false);
  }
  const now = await requestTime();
  if (query.verified === "7d") {
    request = request.eq("verification_status", "verified_source").gte("health_checked_at", new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString());
  }
  const freshness = query.freshness || "active";
  const discoveredAs = discoveryWindowKind(freshness);
  const window = freshnessWindow(discoveredAs || freshness, now);
  const publishedSince = discoveredAs ? null : publicationSince(freshness, now);
  const updates = freshness === "updates";
  const until = new Date(now).toISOString();
  if (updates) {
    const since = publicationSince("24h", now);
    const recent = (column: string) => `and(${column}.gte.${since},${column}.lte.${until})`;
    request = request.or([
      recent("published_at"), recent("discovered_at"),
      `and(discovered_at.is.null,created_at.gte.${since},created_at.lte.${until})`,
    ].join(","));
  } else if (discoveredAs) {
    const since = publicationSince(discoveredAs, now);
    if (since) request = request.gte("discovered_at", since).lte("discovered_at", until);
  } else if (publishedSince) {
    request = request.gte("published_at", publishedSince).lte("published_at", until);
  }
  const availabilityHides = query.availability === "closed" || query.availability === "expired" || query.availability === "paused";
  if ((updates || category === "for-you" || (category === "it" && window.stale === "hide")) && !query.availability) {
    request = request
      .not("listing_status", "in", "(closed,expired,removed)")
      .or("availability_state.is.null,availability_state.not.in.(closed,expired,paused)");
  }
  if (window.stale === "hide" && !availabilityHides) {
    request = request.eq("is_stale", false);
  } else if (window.stale === "only") {
    request = request.eq("is_stale", true);
  }
  if (query.availability === "confirmed") {
    request = request.eq("verification_status", "verified_source")
      .in("availability_state", ["open", "closing_soon"])
      .not("listing_status", "in", "(closed,expired,removed)")
      .gte("health_checked_at", new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString());
  } else if (query.availability === "removed") {
    request = request.eq("listing_status", "removed");
  } else if (query.availability && ["open", "closing_soon", "closed", "expired", "upcoming", "paused", "unknown", "requires_manual"].includes(query.availability)) {
    request = request.eq("availability_state", query.availability);
  }
  if (query.arrangement && ["onsite", "hybrid", "remote"].includes(query.arrangement)) {
    request = request.eq("work_arrangement", query.arrangement);
  }
  if (query.deadline === "14d") {
    request = request.gte("application_deadline", new Date(now).toISOString()).lte("application_deadline", new Date(now + 14 * 24 * 60 * 60 * 1000).toISOString());
  }
  if (query.sort === "discovered") {
    request = request.order("discovered_at", { ascending: false, nullsFirst: false });
  } else if (query.sort === "deadline") {
    request = request.order("application_deadline", { ascending: true, nullsFirst: false });
  } else if (query.sort === "verified") {
    request = request.order("last_verified_at", { ascending: false, nullsFirst: false });
  } else if (query.sort !== "relevance") {
    request = request.order("published_at", { ascending: false, nullsFirst: false });
  }
  const { data, error, count } = await request.order("posted_at", { ascending: false }).order("id", { ascending: true }).range(from, from + pageSize - 1);
  if (error) {
    throw new Error(error.message);
  }
  return {
    jobs: (data ?? []).map((row) => mapJob(row as Record<string, unknown>)),
    total: count ?? 0,
    page,
    pageSize,
  };
}

// Counts come from stored registry rows, not from invented live provider totals.
export async function loadBoardCoverage() {
  const supabase = await createClient();
  return Promise.all(BOARD_PROVIDERS.map(async (provider) => {
    const sources = () => supabase.from("sources").select("id", { count: "exact", head: true })
      .eq("provider", provider.id).eq("enabled", true).eq("terms_review_status", "permitted");
    const [registered, healthy, last] = await Promise.all([
      sources(),
      sources().eq("health", "ok"),
      supabase.from("sources").select("last_successful_at").eq("provider", provider.id)
        .eq("enabled", true).eq("terms_review_status", "permitted").not("last_successful_at", "is", null)
        .order("last_successful_at", { ascending: false }).limit(1),
    ]);
    return {
      ...provider,
      enabled: registered.error ? null : registered.count,
      healthy: healthy.error ? null : healthy.count,
      lastSuccess: last.error ? null : (last.data?.[0]?.last_successful_at as string | undefined) ?? null,
    };
  }));
}

export async function loadJobs(): Promise<Job[]> {
  const { jobs } = await searchJobs({ page: 1, pageSize: 12, city: "india", skipCount: true });
  return jobs;
}

export async function loadRelatedJobs(company: string, exceptId: string): Promise<Job[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .select(JOB_COLUMNS)
    .eq("company", company)
    .neq("id", exceptId)
    .neq("source_ats", "mail")
    .order("posted_at", { ascending: false })
    .limit(4);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => mapJob(row as Record<string, unknown>));
}

export type ResumeAnalysisRecord = {
  id: string;
  company: string;
  role: string;
  score: number;
  createdAt: string;
  jobId: string | null;
  matched: string[];
  missing: string[];
  description: string;
};

export async function loadResumeAnalyses(userId: string): Promise<ResumeAnalysisRecord[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ats_analyses")
    .select("id, target_company, target_role, ats_score, created_at, job_id, matched_keywords, missing_keywords, jd_text")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(12);
  if (error) throw new Error(error.message);
  const words = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 16) : [];
  return (data ?? []).map((row) => ({
    id: String(row.id),
    company: typeof row.target_company === "string" ? row.target_company : "",
    role: typeof row.target_role === "string" ? row.target_role : "",
    score: Number(row.ats_score) || 0,
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    matched: words(row.matched_keywords),
    missing: words(row.missing_keywords),
    description: typeof row.jd_text === "string" ? row.jd_text.slice(0, 12000) : "",
  }));
}

export async function loadJobById(id: string): Promise<Job | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("jobs").select(JOB_COLUMNS).eq("id", id).maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ? mapJob(data as Record<string, unknown>) : null;
}

export async function loadDismissedIds(userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("opportunity_dismissals").select("job_id").eq("user_id", userId);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => row.job_id).filter((id): id is string => typeof id === "string");
}

export async function loadTrackedStatuses(userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .select("id, job_id, status")
    .eq("user_id", userId)
    .is("removed_at", null);
  if (error) {
    throw new Error(error.message);
  }
  const tracked = new Map<string, { applicationId: string; status: ApplicationStatus }>();
  for (const row of data ?? []) {
    if (row.job_id) {
      tracked.set(row.job_id, { applicationId: row.id, status: row.status as ApplicationStatus });
    }
  }
  return tracked;
}

export async function loadVerifiedArrivals() {
  try {
    const supabase = await createClient();
    const since = await freshSinceIso();
    const confirmed = () => supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("verification_status", "verified_source")
      .in("availability_state", ["open", "closing_soon"])
      .not("listing_status", "in", "(closed,expired,removed)")
      .gte("discovered_at", since)
      .neq("source_ats", "mail");
    const [all, india] = await Promise.all([confirmed(), confirmed().eq("country", "India")]);
    if (all.error || india.error || all.count == null || india.count == null) return null;
    return { all: all.count, india: india.count };
  } catch {
    return null;
  }
}

export async function loadMetrics(userId: string) {
  const supabase = await createClient();
  const since = await freshSinceIso();
  const [fresh, ghosts, pipeline] = await Promise.all([
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("is_stale", false)
      .gte("posted_at", since)
      .neq("source_ats", "mail")
      .or("location.ilike.%India%,city.ilike.%India%"),
    supabase.from("jobs").select("id", { count: "exact", head: true }).eq("is_stale", true),
    supabase
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("removed_at", null)
      .neq("status", "rejected")
      .neq("status", "withdrawn"),
  ]);
  const error = fresh.error ?? ghosts.error ?? pipeline.error;
  if (error) {
    throw new Error(error.message);
  }
  return {
    fresh: fresh.count ?? 0,
    ghosts: ghosts.count ?? 0,
    pipeline: pipeline.count ?? 0,
  };
}

export type DeskCard = {
  id: string;
  status: ApplicationStatus;
  company: string;
  title: string;
  city: string;
  applyUrl: string | null;
  jobId: string | null;
  mailed: boolean;
  atsScore: number | null;
  needsReview: boolean;
  needsHistoryReview: boolean;
  availability: string | null;
  listingStatus: string | null;
};

export type MailRow = {
  fromGmail?: boolean;
  id: string;
  subject: string;
  company: string;
  role: string;
  stage: string;
  action: string;
  deadline: string | null;
  confidence: number;
  created_at: string;
  applicationId: string | null;
};

export async function loadDesk(userId: string, overview = false) {
  const supabase = await createClient();
  const since = await freshSinceIso();
  const [applications, fresh, analyses, events, history] = await Promise.all([
    supabase
      .from("applications")
      .select("id, status, job_id, manual_company, manual_title, manual_url, jobs ( title, company, city, apply_url, availability_state, listing_status, health_evidence )")
      .eq("user_id", userId)
      .is("removed_at", null)
      .order("last_updated", { ascending: false })
      .limit(200),
    overview ? Promise.resolve({ error: null, count: null }) : supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("is_stale", false)
      .gte("posted_at", since)
      .neq("source_ats", "mail")
      .or("location.ilike.%India%,city.ilike.%India%"),
    supabase
      .from("ats_analyses")
      .select("ats_score, job_id")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("email_events")
      .select(
        "id, application_id, agent_trace_json, subject, sender, raw_snippet, detected_company, detected_role, classified_stage, action_required, deadline_at, confidence_score, created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(12),
    supabase
      .from("application_status_events")
      .select("application_id, source, new_status, evidence")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(400),
  ]);
  const error =
    applications.error ??
    fresh.error ??
    analyses.error ??
    events.error ??
    history.error;
  if (error) {
    throw new Error(error.message);
  }

  const scores = new Map<string, number>();
  let scoreTotal = 0;
  let scoreCount = 0;
  for (const row of analyses.data ?? []) {
    scoreTotal += Number(row.ats_score) || 0;
    scoreCount += 1;
    if (row.job_id && !scores.has(row.job_id)) {
      scores.set(row.job_id, Number(row.ats_score) || 0);
    }
  }

  const historyByApp = new Map<string, { source: string; new_status: string | null; evidence: { legacy_marker?: string } | null }[]>();
  for (const row of history.data ?? []) {
    if (!row.application_id) {
      continue;
    }
    const list = historyByApp.get(row.application_id) ?? [];
    const evidence = row.evidence && typeof row.evidence === "object" ? (row.evidence as { legacy_marker?: string }) : null;
    list.push({ source: row.source, new_status: row.new_status, evidence });
    historyByApp.set(row.application_id, list);
  }
  const mailed = new Set(
    (events.data ?? []).map((row) => row.application_id).filter((id): id is string => Boolean(id)),
  );
  const companyByApp = new Map<string, { company: string; role: string }>();
  for (const row of events.data ?? []) {
    if (row.application_id && !companyByApp.has(row.application_id)) {
      companyByApp.set(row.application_id, {
        company: receiptLabel(row),
        role: row.detected_role,
      });
    }
  }

  const cards: DeskCard[] = (applications.data ?? []).map((row) => {
    const job = embedJob(row.jobs);
    const memory = companyByApp.get(row.id);
    const timeline = historyByApp.get(row.id) ?? [];
    return {
      id: row.id,
      status: row.status as ApplicationStatus,
      company: job?.company || row.manual_company || memory?.company || "Unlinked role",
      title: job?.title || row.manual_title || memory?.role || "From mail",
      city: job?.city || "",
      applyUrl: job?.apply_url || row.manual_url || null,
      jobId: row.job_id,
      mailed: mailed.has(row.id),
      atsScore: row.job_id ? scores.get(row.job_id) ?? null : null,
      needsReview: needsSubmissionReview(row.status, timeline),
      needsHistoryReview: needsHistoryReview(timeline),
      availability: job?.availability_state ?? null,
      listingStatus: job?.listing_status ?? null,
    };
  });

  const mail: MailRow[] = (events.data ?? []).map((row) => ({
    id: row.id,
    fromGmail: ["apps_script","gmail_oauth"].includes(row.agent_trace_json?.source??""),
    subject: row.subject,
    company: receiptLabel(row) || senderDomain(row.sender) || "Company not confirmed",
    role: row.detected_role,
    stage: storedRejection(row) ? "rejected" : row.classified_stage,
    action: storedRejection(row) ? "No reply required." : row.action_required,
    deadline: row.deadline_at,
    confidence: row.confidence_score,
    created_at: row.created_at,
    applicationId: row.application_id,
  }));

  const active = cards.filter((card) => card.status !== "rejected" && card.status !== "withdrawn").length;
  const interviews = cards.filter(
    (card) => card.status === "interview" || card.status === "assessment",
  ).length;

  return {
    cards,
    mail,
    fresh: fresh.count ?? 0,
    active,
    interviews,
    avgAts: scoreCount ? Math.round(scoreTotal / scoreCount) : null,
  };
}

export async function loadCareerActivity(userId: string) {
  const supabase = await createClient();
  const [applications, events] = await Promise.all([
    supabase.from("applications").select("status").eq("user_id", userId).is("removed_at", null).limit(500),
    supabase.from("application_status_events").select("created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(400),
  ]);
  if (applications.error || events.error) {
    return { statuses: [] as string[], events: [] as string[] };
  }
  return {
    statuses: (applications.data ?? []).map((row) => String(row.status)),
    events: (events.data ?? []).map((row) => String(row.created_at)),
  };
}

function embedJob(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") {
    return null;
  }
  const job = row as {
    title?: string;
    company?: string;
    city?: string;
    apply_url?: string;
    availability_state?: string | null;
    listing_status?: string | null;
    health_evidence?: string | null;
  };
  return {
    title: job.title ?? "",
    company: job.company ?? "",
    city: job.city ?? "",
    apply_url: job.apply_url ?? "",
    availability_state: job.availability_state ?? null,
    listing_status: job.listing_status ?? null,
    health_evidence: job.health_evidence ?? null,
  };
}

export async function loadHomeQueues(userId: string, now: number) {
  const supabase = await createClient();
  const since = new Date(now - 14 * 24 * 60 * 60 * 1000).toISOString();
  const [savedResult, followResult, noticeResult] = await Promise.all([
    supabase
      .from("applications")
      .select("id, status, jobs ( id, title, company, application_deadline, availability_state, listing_status )")
      .eq("user_id", userId)
      .eq("status", "saved")
      .is("removed_at", null)
      .limit(40),
    supabase.from("organization_follows").select("organization_id").eq("user_id", userId).limit(30),
    supabase
      .from("opportunity_notices")
      .select("id, summary, job_id")
      .eq("user_id", userId)
      .eq("kind", "followed_company_hiring")
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(4),
  ]);
  const error = savedResult.error ?? followResult.error ?? noticeResult.error;
  if (error) {
    throw new Error(error.message);
  }
  const closing = savedClosingSoon(
    (savedResult.data ?? []).map((row) => {
      const embedded = Array.isArray(row.jobs) ? row.jobs[0] : row.jobs;
      return {
        id: row.id,
        status: row.status,
        job: embedded
          ? {
              id: embedded.id,
              title: embedded.title,
              company: embedded.company,
              applicationDeadline: embedded.application_deadline,
              availability: embedded.availability_state,
              listingStatus: embedded.listing_status,
            }
          : null,
      };
    }),
    now,
  );
  const orgIds = (followResult.data ?? []).map((row) => row.organization_id).filter((id): id is string => Boolean(id));
  let listed: Array<{ id: string; title: string; company: string; discovered_at: string | null }> = [];
  if (orgIds.length > 0) {
    const jobs = await supabase
      .from("jobs")
      .select("id, title, company, discovered_at")
      .in("organization_id", orgIds)
      .eq("is_stale", false)
      .in("availability_state", ["open", "closing_soon"])
      .gte("discovered_at", since)
      .order("discovered_at", { ascending: false })
      .limit(8);
    if (jobs.error) {
      throw new Error(jobs.error.message);
    }
    listed = jobs.data ?? [];
  }
  return {
    closing,
    followed: followedOrgUpdates(
      (noticeResult.data ?? []).map((row) => ({ id: row.id, summary: row.summary, jobId: row.job_id })),
      listed.map((row) => ({
        id: row.id,
        title: row.title,
        company: row.company,
        discoveredAt: row.discovered_at,
      })),
      now,
    ),
  };
}
