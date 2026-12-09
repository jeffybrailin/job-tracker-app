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

export function requestTime() {
  return Date.now();
}

export async function requireUser() {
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
    tracked.set(row.job_id, row.status as ApplicationStatus);
  }
  return tracked;
}

export async function loadMetrics(userId: string) {
  const supabase = await createClient();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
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
