import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { mapJob } from "@/lib/jobs";
import { emptyLinks, parseLinks } from "@/lib/profile";
import {
  emptyGitHubData,
  emptyResume,
  parseAlertPreferences,
  parseGitHubData,
  parseResume,
} from "@/lib/records";
import type { ApplicationStatus, Job, Profile } from "@/lib/types/database";

const JOB_COLUMNS =
  "id, external_id, company, title, location, apply_url, source_ats, description_snippet, posted_at, is_stale, created_at, role_category, experience_band, city, company_type, source_portal, freshness_status";

export async function requestTime() {
  await connection();
  return Date.now();
}

async function freshSinceIso() {
  const now = await requestTime();
  return new Date(now - 24 * 60 * 60 * 1000).toISOString();
}

export async function requireUser() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }
  return { supabase, user };
}

export async function loadProfile(userId: string): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "user_id, full_name, headline, links_json, parsed_resume_json, github_data_json, alert_preferences_json, created_at, updated_at",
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
    created_at: now,
    updated_at: now,
  };
}

export async function loadJobs(): Promise<Job[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .select(JOB_COLUMNS)
    .neq("source_ats", "mail")
    .order("posted_at", { ascending: false })
    .limit(200);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => mapJob(row as Record<string, unknown>));
}

export async function loadTrackedStatuses(userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .select("job_id, status")
    .eq("user_id", userId);
  if (error) {
    throw new Error(error.message);
  }
  const tracked = new Map<string, ApplicationStatus>();
  for (const row of data ?? []) {
    if (row.job_id) {
      tracked.set(row.job_id, row.status as ApplicationStatus);
    }
  }
  return tracked;
}

export async function loadMetrics(userId: string) {
  const supabase = await createClient();
  const since = await freshSinceIso();
  const [fresh, ghosts, pipeline] = await Promise.all([
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("is_stale", false)
      .gte("posted_at", since),
    supabase.from("jobs").select("id", { count: "exact", head: true }).eq("is_stale", true),
    supabase
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .neq("status", "rejected"),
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
};

export type MailRow = {
  id: string;
  subject: string;
  company: string;
  role: string;
  stage: string;
  action: string;
  deadline: string | null;
  confidence: number;
  created_at: string;
};

export async function loadDesk(userId: string) {
  const supabase = await createClient();
  const since = await freshSinceIso();
  const [applications, fresh, analyses, events] = await Promise.all([
    supabase
      .from("applications")
      .select("id, status, job_id, jobs ( title, company, city, apply_url )")
      .eq("user_id", userId)
      .order("last_updated", { ascending: false })
      .limit(200),
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("is_stale", false)
      .gte("posted_at", since)
      .neq("source_ats", "mail"),
    supabase
      .from("ats_analyses")
      .select("ats_score, job_id")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("email_events")
      .select(
        "id, application_id, subject, detected_company, detected_role, classified_stage, action_required, deadline_at, confidence_score, created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const error = applications.error ?? fresh.error ?? analyses.error ?? events.error;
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

  const mailed = new Set(
    (events.data ?? []).map((row) => row.application_id).filter((id): id is string => Boolean(id)),
  );
  const companyByApp = new Map<string, { company: string; role: string }>();
  for (const row of events.data ?? []) {
    if (row.application_id && !companyByApp.has(row.application_id)) {
      companyByApp.set(row.application_id, {
        company: row.detected_company,
        role: row.detected_role,
      });
    }
  }

  const cards: DeskCard[] = (applications.data ?? []).map((row) => {
    const job = embedJob(row.jobs);
    const memory = companyByApp.get(row.id);
    return {
      id: row.id,
      status: row.status as ApplicationStatus,
      company: job?.company || memory?.company || "Unlinked role",
      title: job?.title || memory?.role || "From mail",
      city: job?.city || "",
      applyUrl: job?.apply_url || null,
      jobId: row.job_id,
      mailed: mailed.has(row.id),
      atsScore: row.job_id ? scores.get(row.job_id) ?? null : null,
    };
  });

  const mail: MailRow[] = (events.data ?? []).map((row) => ({
    id: row.id,
    subject: row.subject,
    company: row.detected_company,
    role: row.detected_role,
    stage: row.classified_stage,
    action: row.action_required,
    deadline: row.deadline_at,
    confidence: row.confidence_score,
    created_at: row.created_at,
  }));

  const active = cards.filter((card) => card.status !== "rejected").length;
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

function embedJob(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") {
    return null;
  }
  const job = row as { title?: string; company?: string; city?: string; apply_url?: string };
  return {
    title: job.title ?? "",
    company: job.company ?? "",
    city: job.city ?? "",
    apply_url: job.apply_url ?? "",
  };
}
