"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { alertReason, jobMatchesPreferences, mapJob } from "@/lib/jobs";
import { isValidProfileUrl, readLink } from "@/lib/profile";
import { parseResume } from "@/lib/records";
import type {
  AlertPreferences,
  ApplicationStatus,
  ParsedResume,
  ProfileLinks,
} from "@/lib/types/database";

export type ProfileActionState = {
  error?: string;
  saved?: boolean;
  message?: string;
};

const LIMITS = {
  fullName: 120,
  headline: 180,
  link: 300,
} as const;

const LINK_LABELS: Record<keyof ProfileLinks, string> = {
  linkedin: "LinkedIn",
  github: "GitHub",
  leetcode: "LeetCode",
  portfolio: "Portfolio",
};

function bounded(value: string, limit: number, label: string) {
  if (value.length > limit) {
    return `${label} must be ${limit} characters or fewer.`;
  }
  return null;
}

export async function saveProfile(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const fullName = String(formData.get("full_name") ?? "").trim();
  const headline = String(formData.get("headline") ?? "").trim();
  const links: ProfileLinks = {
    linkedin: readLink(formData, "linkedin"),
    github: readLink(formData, "github"),
    leetcode: readLink(formData, "leetcode"),
    portfolio: readLink(formData, "portfolio"),
  };

  const lengthError =
    bounded(fullName, LIMITS.fullName, "Full name") ??
    bounded(headline, LIMITS.headline, "Headline");

  if (lengthError) {
    return { error: lengthError };
  }

  for (const key of Object.keys(links) as (keyof ProfileLinks)[]) {
    const value = links[key];
    const label = LINK_LABELS[key];
    const tooLong = bounded(value, LIMITS.link, label);
    if (tooLong) {
      return { error: tooLong };
    }
    if (!isValidProfileUrl(value)) {
      return { error: `${label} needs a full http or https URL.` };
    }
  }

  const { error: saveError } = await supabase.from("profiles").upsert(
    {
      user_id: user.id,
      full_name: fullName,
      headline: headline,
      links_json: links,
    },
    { onConflict: "user_id" },
  );

  if (saveError) {
    return { error: saveError.message };
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/profile");
  return { saved: true };
}

export async function trackJob(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  const jobId = String(formData.get("job_id") ?? "");
  const requested = formData.get("status") === "applied" ? "applied" : "saved";
  if (!jobId) {
    return { error: "Choose a role to track." };
  }

  const { data: existing } = await supabase
    .from("applications")
    .select("status")
    .eq("user_id", user.id)
    .eq("job_id", jobId)
    .maybeSingle();

  if (existing?.status) {
    if (requested === "applied" && existing.status === "saved") {
      const { error } = await supabase
        .from("applications")
        .update({
          status: "applied",
          applied_at: new Date().toISOString(),
        })
        .eq("user_id", user.id)
        .eq("job_id", jobId);
      if (error) {
        return { error: error.message };
      }
      revalidatePipeline();
      return { saved: true, message: "Marked as applied." };
    }
    return { saved: true, message: "Already in your pipeline." };
  }

  const { error } = await supabase.from("applications").insert({
    user_id: user.id,
    job_id: jobId,
    status: requested satisfies ApplicationStatus,
    applied_at: requested === "applied" ? new Date().toISOString() : null,
  });
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return {
    saved: true,
    message: requested === "applied" ? "Marked as applied." : "Saved to your pipeline.",
  };
}

export async function saveAlertPreferences(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  const preferences: AlertPreferences = {
    roles: formData.getAll("roles").map(String),
    experience: formData.getAll("experience").map(String),
    locations: formData.getAll("locations").map(String),
    enabled: formData.get("enabled") === "on",
  };

  const { error } = await supabase
    .from("profiles")
    .update({ alert_preferences_json: preferences })
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }

  const { data: rows } = await supabase
    .from("jobs")
    .select(
      "id, external_id, company, title, location, apply_url, source_ats, description_snippet, posted_at, is_stale, created_at, role_category, experience_band, city, company_type, source_portal, freshness_status",
    )
    .eq("is_stale", false)
    .order("posted_at", { ascending: false })
    .limit(200);

  const matches = (rows ?? [])
    .map((row) => mapJob(row as Record<string, unknown>))
    .filter((job) => jobMatchesPreferences(job, preferences, Date.now()));

  if (matches.length > 0) {
    const { error: alertError } = await supabase.from("job_alerts").upsert(
      matches.map((job) => ({
        user_id: user.id,
        job_id: job.id,
        matched_reason: alertReason(job, preferences),
        is_read: false,
      })),
      { onConflict: "user_id,job_id", ignoreDuplicates: true },
    );
    if (alertError) {
      return { error: alertError.message };
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/alerts");
  return { saved: true, message: "Alert rule saved." };
}

export async function saveParsedResume(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(String(formData.get("resume_json") ?? "{}"));
  } catch {
    return { error: "The resume cards could not be read." };
  }
  const resume: ParsedResume = parseResume(parsed);
  const { error } = await supabase
    .from("profiles")
    .update({ parsed_resume_json: resume })
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/profile");
  return { saved: true, message: "Resume cards saved." };
}

export async function setApplicationStatus(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }

  const applicationId = String(formData.get("application_id") ?? "");
  const status = String(formData.get("status") ?? "");
  const allowed: ApplicationStatus[] = [
    "saved",
    "applied",
    "assessment",
    "interview",
    "offer",
    "rejected",
  ];
  if (!applicationId || !allowed.includes(status as ApplicationStatus)) {
    return { error: "Choose a pipeline stage." };
  }

  const patch: { status: ApplicationStatus; applied_at?: string } = {
    status: status as ApplicationStatus,
  };
  if (status === "applied") {
    patch.applied_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from("applications")
    .update(patch)
    .eq("id", applicationId)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: `Moved to ${status}.` };
}

function revalidatePipeline() {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/alerts");
  revalidatePath("/dashboard/tracker");
  revalidatePath("/dashboard/live-jobs");
  revalidatePath("/dashboard/mail-agents");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
