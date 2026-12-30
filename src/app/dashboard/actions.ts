"use server";

import { lookup } from "node:dns/promises";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  canStartFromListing,
  confirmRecordedSubmission,
  confirmSubmitted,
  historyReviewDecision,
  portalTransition,
  revertUnconfirmedApplication,
  safeApplyUrl,
  stageChange,
  type StatusSource,
} from "@/lib/application-status";
import { alertReason, jobMatchesPreferences, mapJob } from "@/lib/jobs";
import { sameTrackedApplication } from "@/lib/career-platform";
import { parseStudentProfile, publicHttpsProblem, extractAnnouncement, plainExcerpt, isPrivateAddress, withPreservedProfileFields, type ProfileReminder } from "@/lib/opportunity";
import { confirmReviewedEvent } from "@/lib/mail/recruiting";
import { addReminder, reminderInstant, reminderKey, timezoneOk } from "@/lib/reminders";
import { cancelDelivery, deliveryIdempotencyKey, enqueueDelivery, unsubscribe } from "@/lib/reminder-queue";
import { openSupabaseReminderQueue } from "@/lib/reminder-supabase-queue";
import { isValidProfileUrl, readLink } from "@/lib/profile";
import {
  alertPayload,
  deleteAlertRule,
  parseAlertPreferences,
  parseResume,
  setAlertRulePaused,
  upsertAlertRule,
} from "@/lib/records";
import { ownsRecord } from "@/lib/ui-state";
import { createClient } from "@/lib/supabase/server";
import type {
  ApplicationStatus,
  MailStage,
  ParsedResume,
  ProfileLinks,
} from "@/lib/types/database";

export type ProfileActionState = {
  error?: string;
  saved?: boolean;
  message?: string;
  prompt?: boolean;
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

function commaList(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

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

  const { data: currentProfile } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  const existingStudent = parseStudentProfile(currentProfile?.student_profile_json);
  const student = parseStudentProfile({
    college: String(formData.get("college") ?? ""),
    country: String(formData.get("country") ?? ""),
    nationality: String(formData.get("nationality") ?? ""),
    degree: String(formData.get("degree") ?? ""),
    department: String(formData.get("department") ?? ""),
    academicYear: String(formData.get("academic_year") ?? ""),
    graduationYear: String(formData.get("graduation_year") ?? ""),
    researchInterests: commaList(formData.get("research_interests")),
    skills: commaList(formData.get("skills")),
    preferredRoles: commaList(formData.get("preferred_roles")),
    preferredCountries: commaList(formData.get("preferred_countries")),
    workArrangements: commaList(formData.get("work_arrangements")),
    internshipAvailability: String(formData.get("internship_availability") ?? ""),
    fundingPreference: String(formData.get("funding_preference") ?? ""),
    careerStage: existingStudent.careerStage,
    lookingFor: existingStudent.lookingFor,
    industries: existingStudent.industries,
    onboardingStatus: existingStudent.onboardingStatus,
    reminders: existingStudent.reminders,
    resumeVersions: existingStudent.resumeVersions,
    notificationPreferences: existingStudent.notificationPreferences,
    reminderQueue: existingStudent.reminderQueue,
  });

  const { error: saveError } = await supabase.from("profiles").upsert(
    {
      user_id: user.id,
      full_name: fullName,
      headline: headline,
      links_json: links,
      student_profile_json: withPreservedProfileFields(currentProfile?.student_profile_json, student),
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

export async function importOpportunity(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const sourceUrl = String(formData.get("source_url") ?? "").trim();
  const pasted = String(formData.get("pasted_text") ?? "").trim().slice(0, 8000);
  if (!sourceUrl && pasted.length < 20) {
    return { error: "Paste an https link or at least a short announcement." };
  }
  let excerpt = pasted;
  if (sourceUrl) {
    const fetched = await fetchPublicExcerpt(sourceUrl);
    if ("error" in fetched && fetched.error) {
      if (!pasted) return { error: fetched.error };
    } else if ("excerpt" in fetched && fetched.excerpt) {
      excerpt = pasted ? `${pasted}\n${fetched.excerpt}` : fetched.excerpt;
    }
  }
  const extracted = extractAnnouncement({ url: sourceUrl || null, text: excerpt });
  const { error } = await supabase.from("opportunity_imports").insert({
    user_id: user.id,
    source_url: sourceUrl || null,
    pasted_text: pasted || null,
    title: extracted.title,
    organization_name: extracted.organization,
    review_status: "needs_review",
    extracted,
  });
  if (error) {
    return { error: "The announcement could not be saved for review." };
  }
  revalidatePath("/dashboard/live-jobs");
  return { saved: true, message: "Saved for review. This did not publish a public listing, and the details stay unverified." };
}

export async function dismissOpportunity(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const jobId = String(formData.get("job_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    return { error: "Choose an opportunity to dismiss." };
  }
  const { error } = await supabase.from("opportunity_dismissals").upsert(
    { user_id: user.id, job_id: jobId },
    { onConflict: "user_id,job_id" },
  );
  if (error) {
    return { error: "That opportunity could not be dismissed." };
  }
  revalidatePath("/dashboard/live-jobs");
  return { saved: true };
}

async function fetchPublicExcerpt(value: string): Promise<{ excerpt: string } | { error: string }> {
  const problem = publicHttpsProblem(value);
  if (problem) return { error: problem };
  const url = new URL(value);
  try {
    const addresses = await lookup(url.hostname, { all: true });
    if (addresses.length === 0 || addresses.some((item) => isPrivateAddress(item.address))) {
      return { error: "That address is not a public website." };
    }
  } catch {
    return { error: "That website could not be resolved." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let current = url;
    for (let hop = 0; hop < 3; hop += 1) {
      const response = await fetch(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": "GrowTrack/1.0" },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) return { error: "The link redirected without a destination." };
        const next = new URL(location, current);
        const nextProblem = publicHttpsProblem(next.toString());
        if (nextProblem) return { error: nextProblem };
        const nextAddresses = await lookup(next.hostname, { all: true });
        if (nextAddresses.some((item) => isPrivateAddress(item.address))) {
          return { error: "That address is not a public website." };
        }
        current = next;
        continue;
      }
      if (!response.ok) {
        return { error: `The page returned ${response.status}. Paste the announcement text instead.` };
      }
      const declared = Number(response.headers.get("content-length") || 0);
      if (declared > 200_000) return { error: "That page is too large to import." };
      const body = await response.text();
      if (body.length > 200_000) return { error: "That page is too large to import." };
      return { excerpt: plainExcerpt(body, 4000) };
    }
    return { error: "The link redirected too many times." };
  } catch {
    return { error: "The page could not be fetched. Paste the announcement text instead." };
  } finally {
    clearTimeout(timer);
  }
}

export async function saveJob(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const jobId = String(formData.get("job_id") ?? "");
  if (!jobId) {
    return { error: "Choose a role to save." };
  }

  const existing = await loadApplication(supabase, user.id, jobId);
  if (existing && !existing.removed_at) {
    return { saved: true, message: "Already in your applications." };
  }
  if (existing?.removed_at) {
    const { error: restoreError } = await supabase
      .from("applications")
      .update({ removed_at: null })
      .eq("id", existing.id)
      .eq("user_id", user.id);
    if (restoreError) {
      return { error: restoreError.message };
    }
    revalidatePipeline();
    return { saved: true, message: "Saved." };
  }

  const recorded = await recordTransition(supabase, {
    userId: user.id,
    jobId,
    status: "saved",
    source: "user_correction",
    evidence: { reason: "saved" },
  });
  if (recorded.error) {
    return { error: recorded.error };
  }
  revalidatePipeline();
  return { saved: true, message: "Saved." };
}

export async function startApplication(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const jobId = String(formData.get("job_id") ?? "");
  if (!jobId) {
    return { error: "Choose a role to apply for." };
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("apply_url, availability_state, listing_status")
    .eq("id", jobId)
    .maybeSingle();
  if (jobError) {
    return { error: jobError.message };
  }
  if (!safeApplyUrl(job?.apply_url)) {
    return { error: "This role has no verified application link." };
  }

  if (!canStartFromListing(job?.availability_state, job?.listing_status)) {
    return { error: "This listing is not accepting new applications. Your tracker was not changed." };
  }

  const existing = await loadApplication(supabase, user.id, jobId);
  const decision = portalTransition((existing?.status as ApplicationStatus | undefined) ?? null);
  if (decision.status && decision.source) {
    const recorded = await recordTransition(supabase, {
      userId: user.id,
      applicationId: existing?.id ?? null,
      jobId,
      status: decision.status,
      source: decision.source,
      evidence: { reason: "portal_opened" },
    });
    if (recorded.error) {
      return { error: recorded.error };
    }
  }

  revalidatePipeline();
  return {
    saved: true,
    prompt: decision.prompt,
    message: decision.prompt
      ? "The application page is open. Did you submit it?"
      : "The posting is open. Your current status was left as it is.",
  };
}

export async function confirmApplication(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const jobId = String(formData.get("job_id") ?? "");
  const submitted = formData.get("submitted") === "yes";
  if (!jobId) {
    return { error: "Choose a role first." };
  }

  const existing = await loadApplication(supabase, user.id, jobId);
  if (!existing) {
    return { error: "Start the application before confirming it." };
  }
  const current = existing.status as ApplicationStatus;
  if (!submitted) {
    return { saved: true, prompt: false, message: `Kept as ${current === "saved" ? "saved" : "application started"}.` };
  }

  const decision = confirmSubmitted(current);
  if (!decision.status) {
    return { saved: true, prompt: false, message: "Your current status was left as it is." };
  }
  const recorded = await recordTransition(supabase, {
    userId: user.id,
    applicationId: existing.id,
    status: decision.status,
    source: "manual_confirmation",
    evidence: { reason: "user_confirmed_submission" },
  });
  if (recorded.error) {
    return { error: recorded.error };
  }
  revalidatePipeline();
  return { saved: true, prompt: false, message: "Marked as applied." };
}

export async function resolveApplicationReview(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const applicationId = String(formData.get("application_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!applicationId) {
    return { error: "Choose an application to review." };
  }

  const { data: existing, error: readError } = await supabase
    .from("applications")
    .select("id, status")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) {
    return { error: readError.message };
  }
  if (!existing) {
    return { error: "That application is not in your account." };
  }

  const current = existing.status as ApplicationStatus;
  if (decision === "submitted") {
    if (current === "applied") {
      const next = confirmRecordedSubmission(current);
      if (!next) {
        return { error: "Only an applied role can be confirmed from review." };
      }
      const recorded = await recordTransition(supabase, {
        userId: user.id,
        applicationId,
        status: next.status,
        source: "manual_confirmation",
        allowSameStatusEvent: true,
        evidence: { reason: "user_confirmed_existing_application" },
      });
      if (recorded.error) {
        return { error: recorded.error };
      }
      revalidatePipeline();
      return { saved: true, message: "Submission confirmed." };
    }
    const next = confirmSubmitted(current);
    if (!next.status) {
      return { error: "This stage cannot be confirmed as submitted from review." };
    }
    const recorded = await recordTransition(supabase, {
      userId: user.id,
      applicationId,
      status: next.status,
      source: "manual_confirmation",
      evidence: { reason: "user_confirmed_submission" },
    });
    if (recorded.error) {
      return { error: recorded.error };
    }
    revalidatePipeline();
    return { saved: true, message: "Marked as applied." };
  }

  if (decision === "not_submitted") {
    const next = revertUnconfirmedApplication(current);
    if (!next) {
      return { error: "Only an applied role can be moved back from review." };
    }
    const recorded = await recordTransition(supabase, {
      userId: user.id,
      applicationId,
      status: next.status,
      source: next.source,
      clearAppliedAt: next.clearAppliedAt,
      evidence: { reason: "user_rejected_false_applied" },
    });
    if (recorded.error) {
      return { error: recorded.error };
    }
    revalidatePipeline();
    return { saved: true, message: "Moved back to saved." };
  }

  if (decision === "opened" || decision === "keep") {
    const next = historyReviewDecision(decision);
    const recorded = await recordTransition(supabase, {
      userId: user.id,
      applicationId,
      status: next.status,
      source: next.source,
      clearAppliedAt: next.clearAppliedAt,
      allowSameStatusEvent: next.sameStatusEvent,
      evidence: { reason: decision === "opened" ? "user_confirmed_portal_opened" : "history_reviewed" },
    });
    if (recorded.error) {
      return { error: recorded.error };
    }
    revalidatePipeline();
    return { saved: true, message: decision === "opened" ? "Marked as application started." : "Kept as saved." };
  }

  return { error: "Choose whether you submitted this application." };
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

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("alert_preferences_json")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) {
    return { error: profileError.message };
  }
  const current = parseAlertPreferences(profile?.alert_preferences_json);
  const intents = formData.getAll("intent").map(String);
  const intent = intents.includes("delete") ? "delete" : intents.includes("pause") ? "pause" : "save";
  const ruleId = String(formData.get("rule_id") ?? "").trim().slice(0, 80);
  const ruleName = String(formData.get("rule_name") ?? "").trim().slice(0, 80) || "Job alert";
  let preferences = current;
  if (intent === "delete") {
    if (!ruleId) {
      return { error: "Choose an alert rule to delete." };
    }
    preferences = deleteAlertRule(current.rules, ruleId);
  } else if (intent === "pause") {
    if (!ruleId) {
      return { error: "Choose an alert rule to pause." };
    }
    preferences = setAlertRulePaused(current.rules, ruleId, formData.get("paused") === "on");
  } else {
    const id = ruleId || crypto.randomUUID();
    preferences = upsertAlertRule(current.rules, {
      id,
      name: ruleName,
      roles: formData.getAll("roles").map(String),
      experience: formData.getAll("experience").map(String),
      locations: formData.getAll("locations").map(String),
      categories: formData.getAll("categories").map(String).slice(0, 8),
      paused: formData.get("paused") === "on",
    });
  }

  const { error } = await supabase
    .from("profiles")
    .update({ alert_preferences_json: preferences })
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }

  const rows = [];
  for (let page = 0; page < 8; page += 1) {
    const from = page * 100;
    const { data, error: jobsError } = await supabase
      .from("jobs")
      .select(
        "id, external_id, company, title, location, apply_url, source_ats, description_snippet, posted_at, is_stale, created_at, role_category, experience_band, city, company_type, source_portal, freshness_status, opportunity_type",
      )
      .eq("is_stale", false)
      .neq("source_ats", "mail")
      .order("posted_at", { ascending: false })
      .range(from, from + 99);
    if (jobsError) {
      return { error: jobsError.message };
    }
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < 100) {
      break;
    }
  }

  const matches = rows
    .map((row) => mapJob(row as Record<string, unknown>))
    .filter((job) => jobMatchesPreferences(job, preferences, Date.now()));

  if (matches.length > 0) {
    const { error: alertError } = await supabase.from("job_alerts").upsert(
      alertPayload(
        user.id,
        matches.map((job) => ({ id: job.id, reason: alertReason(job, preferences) })),
      ),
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

export async function useResumeVersion(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const versionId = String(formData.get("version_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return;
  const { data, error } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (error || !data) return;
  const version = parseStudentProfile(data.student_profile_json).resumeVersions.find((item) => item.id === versionId);
  if (!version) return;
  const { error: updateError } = await supabase.from("profiles").update({ parsed_resume_json: version.resume }).eq("user_id", user.id);
  if (updateError) return;
  revalidatePath("/dashboard/ats-studio");
  revalidatePath("/dashboard/profile");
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
    "started",
    "applied",
    "assessment",
    "interview",
    "offer",
    "rejected",
    "withdrawn",
  ];
  if (!applicationId || !allowed.includes(status as ApplicationStatus)) {
    return { error: "Choose an application status." };
  }

  const { data: existing, error: readError } = await supabase
    .from("applications")
    .select("status")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) {
    return { error: readError.message };
  }
  if (!existing) {
    return { error: "That application is not in your account." };
  }

  const next = stageChange(existing.status as ApplicationStatus, status as ApplicationStatus);
  if (!next.status) {
    return { saved: true, message: "Status left unchanged." };
  }

  const recorded = await recordTransition(supabase, {
    userId: user.id,
    applicationId,
    status: next.status,
    source: next.source,
    clearAppliedAt: next.clearAppliedAt,
    evidence: { reason: "stage_change" },
  });
  if (recorded.error) {
    return { error: recorded.error };
  }
  revalidatePipeline();
  return { saved: true, message: "Status updated." };
}

const CAREER_STAGES = new Set(["college", "recent_graduate", "professional", "researcher", "switcher"]);
const LOOKING_FOR = new Set(["full_time", "internships", "startups", "international", "research", "remote", "scholarships", "fellowships"]);
const REMINDER_KINDS = new Set(["deadline", "interview", "assessment", "follow_up", "document", "research"]);

async function saveStudentProfile(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  student: ReturnType<typeof parseStudentProfile>,
  existingRaw: unknown,
) {
  const { error } = await supabase.from("profiles").upsert(
    { user_id: userId, student_profile_json: withPreservedProfileFields(existingRaw, student) },
    { onConflict: "user_id" },
  );
  return error?.message ?? null;
}

export async function saveOnboarding(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const { data: current, error: readError } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (readError) redirect("/dashboard/onboarding?notice=save");
  const student = parseStudentProfile(current?.student_profile_json);
  if (String(formData.get("intent") ?? "") === "skip") {
    student.onboardingStatus = "skipped";
  } else {
    const stage = String(formData.get("career_stage") ?? "");
    student.careerStage = CAREER_STAGES.has(stage) ? stage : student.careerStage;
    student.lookingFor = formData.getAll("looking_for").map((item) => String(item)).filter((item) => LOOKING_FOR.has(item)).slice(0, 8);
    student.preferredRoles = commaList(formData.get("preferred_roles"));
    student.skills = commaList(formData.get("skills"));
    student.industries = commaList(formData.get("industries"));
    student.preferredCountries = commaList(formData.get("preferred_countries"));
    student.workArrangements = commaList(formData.get("work_arrangements")).filter((item) => ["remote", "hybrid", "onsite"].includes(item));
    student.academicYear = String(formData.get("academic_year") ?? "").trim().slice(0, 40);
    student.degree = String(formData.get("degree") ?? "").trim().slice(0, 80);
    student.onboardingStatus = "completed";
  }
  const message = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
  if (message) redirect("/dashboard/onboarding?notice=save");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/live-jobs");
  revalidatePath("/dashboard/settings");
  redirect(student.onboardingStatus === "skipped" ? "/dashboard" : "/dashboard/live-jobs?category=for-you");
}

async function mirrorReminder(userId: string, reminder: ProfileReminder, previousKey?: string) {
  try {
    const queue = await openSupabaseReminderQueue();
    if (!queue) return;
    const now = new Date().toISOString();
    const next = {
      userId,
      recipient: "",
      reminderKey: reminderKey(reminder),
      title: reminder.title,
      dueAt: reminder.dueAt,
      timezone: reminder.timezone,
      now,
    };
    if (previousKey && previousKey !== next.reminderKey) {
      await queue.edit({ userId, previousKey, next });
      return;
    }
    await queue.enqueue(next);
  } catch {
    return;
  }
}

async function cancelMirroredReminder(userId: string, key: string) {
  try {
    const queue = await openSupabaseReminderQueue();
    if (!queue) return;
    await queue.cancel(userId, deliveryIdempotencyKey(key), new Date().toISOString());
  } catch {
    return;
  }
}

export async function createReminder(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const title = String(formData.get("title") ?? "").trim().slice(0, 140);
  const dueAt = String(formData.get("due_at") ?? "").trim().slice(0, 40);
  const timezone = String(formData.get("timezone") ?? "Asia/Kolkata").trim();
  const kind = String(formData.get("kind") ?? "deadline");
  if (title.length < 2 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dueAt)) {
    redirect("/dashboard/settings?notice=invalid");
  }
  if (!timezoneOk(timezone) || !Number.isFinite(reminderInstant(dueAt, timezone)) || !REMINDER_KINDS.has(kind)) {
    redirect("/dashboard/settings?notice=invalid");
  }
  const { data: current, error: readError } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (readError) redirect("/dashboard/settings?notice=save");
  const student = parseStudentProfile(current?.student_profile_json);
  const reminder: ProfileReminder = {
    id: crypto.randomUUID(),
    title,
    dueAt,
    timezone,
    kind: kind as ProfileReminder["kind"],
    status: "open",
  };
  const saved = addReminder(student.reminders, reminder);
  if (saved.error) redirect(`/dashboard/settings?notice=${saved.error}`);
  student.reminders = saved.reminders;
  const queued = enqueueDelivery(student.reminderQueue, { reminderKey: reminderKey(reminder), now: new Date().toISOString() });
  student.reminderQueue = queued.queue;
  const message = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
  if (message) redirect("/dashboard/settings?notice=save");
  await mirrorReminder(user.id, reminder);
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings");
}

function internshipBack(formData: FormData) {
  const window = String(formData.get("window") ?? "");
  if (window === "open" || window === "upcoming" || window === "closing_soon" || window === "closed") {
    return `/dashboard/internships?window=${window}`;
  }
  return "/dashboard/internships";
}

function withNotice(path: string, notice: string) {
  return `${path}${path.includes("?") ? "&" : "?"}notice=${notice}`;
}

export async function bookmarkUpcoming(formData: FormData) {
  const result = await saveJob({}, formData);
  redirect(withNotice(internshipBack(formData), result.error ? "save" : "saved"));
}

export async function requestProgrammeReminder(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const back = internshipBack(formData);
  const jobId = String(formData.get("job_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) redirect(withNotice(back, "no-date"));
  const { data: job, error } = await supabase
    .from("jobs")
    .select("title, availability_state, program_start_date, application_deadline")
    .eq("id", jobId)
    .maybeSingle();
  if (error || !job) redirect(withNotice(back, "save"));
  const opening = job.availability_state === "upcoming" ? job.program_start_date : null;
  const day = String(opening || job.application_deadline || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) redirect(withNotice(back, "no-date"));
  const dueAt = `${day}T09:00`;
  const timezone = "Asia/Kolkata";
  const title = `Check ${String(job.title || "programme")}`.slice(0, 140);
  const { data: current, error: readError } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (readError) redirect(withNotice(back, "save"));
  const student = parseStudentProfile(current?.student_profile_json);
  if (student.notificationPreferences.unsubscribedAt) redirect(withNotice(back, "unsubscribed"));
  const reminder: ProfileReminder = { id: crypto.randomUUID(), title, dueAt, timezone, kind: "research", status: "open" };
  const saved = addReminder(student.reminders, reminder);
  if (saved.error) redirect(withNotice(back, saved.error));
  student.reminders = saved.reminders;
  const queued = enqueueDelivery(student.reminderQueue, { reminderKey: reminderKey(reminder), now: new Date().toISOString() });
  student.reminderQueue = queued.queue;
  const message = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
  if (message) redirect(withNotice(back, "save"));
  await mirrorReminder(user.id, reminder);
  revalidatePath("/dashboard/internships");
  revalidatePath("/dashboard/settings");
  redirect(withNotice(back, "reminder"));
}

export async function setReminderEmailPreference(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const intent = String(formData.get("intent") ?? "");
  const { data: current, error: readError } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (readError) redirect("/dashboard/settings?notice=save");
  const student = parseStudentProfile(current?.student_profile_json);
  if (intent === "unsubscribe") {
    student.notificationPreferences = unsubscribe(new Date().toISOString());
  } else if (intent === "in-app") {
    student.notificationPreferences = { emailEnabled: false, unsubscribedAt: null };
  } else {
    redirect("/dashboard/settings?notice=invalid");
  }
  const message = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
  if (message) redirect("/dashboard/settings?notice=save");
  if (intent === "unsubscribe" && student.notificationPreferences.unsubscribedAt) {
    try {
      const queue = await openSupabaseReminderQueue();
      if (queue) await queue.unsubscribe(user.id, student.notificationPreferences.unsubscribedAt);
    } catch {
      // The saved preference remains. A down queue must not send.
    }
  }
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings?notice=notifications");
}

export async function confirmMailReview(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const eventId = String(formData.get("event_id") ?? "");
  const applicationId = String(formData.get("application_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[0-9a-f-]{36}$/i.test(applicationId)) {
    redirect("/dashboard/settings?notice=review");
  }
  const { data: event, error: eventError } = await supabase
    .from("email_events")
    .select("id, application_id, classified_stage, confidence_score, detected_company, detected_role, subject, agent_trace_json")
    .eq("id", eventId)
    .eq("user_id", user.id)
    .maybeSingle();
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id, status")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle();
  const trace = event?.agent_trace_json;
  const source = trace && typeof trace === "object" && "source" in trace ? trace.source : null;
  const decision = confirmReviewedEvent({
    eventOwned: !eventError && Boolean(event),
    alreadyLinked: Boolean(event?.application_id),
    applicationOwned: !applicationError && Boolean(application) && source === "apps_script",
    currentStatus: (application?.status ?? "saved") as ApplicationStatus,
    stage: (event?.classified_stage ?? "general_update") as MailStage,
    confidence: Number(event?.confidence_score ?? 0),
  });
  if (!decision.ok || !event || !application) redirect("/dashboard/settings?notice=review");
  const { data: linked, error: linkError } = await supabase
    .from("email_events")
    .update({ application_id: application.id })
    .eq("id", event.id)
    .eq("user_id", user.id)
    .is("application_id", null)
    .select("id");
  if (linkError || !linked?.length) redirect("/dashboard/settings?notice=review");
  if (decision.nextStatus) {
    const recorded = await recordTransition(supabase, {
      userId: user.id,
      applicationId: application.id,
      status: decision.nextStatus,
      source: "email_confirmation",
      emailEventId: event.id,
      confidence: Number(event.confidence_score ?? 0),
      evidence: {
        company: event.detected_company,
        role: event.detected_role,
        stage: event.classified_stage,
        subject: event.subject,
        source: "apps_script_review",
      },
    });
    if (recorded.error) redirect("/dashboard/settings?notice=review");
  }
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/tracker");
  redirect("/dashboard/settings?notice=linked");
}

export async function updateReminder(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  const { data: current, error: readError } = await supabase.from("profiles").select("student_profile_json").eq("user_id", user.id).maybeSingle();
  if (readError) redirect("/dashboard/settings?notice=save");
  const student = parseStudentProfile(current?.student_profile_json);
  if (intent === "edit") {
    const title = String(formData.get("title") ?? "").trim().slice(0, 140);
    const dueAt = String(formData.get("due_at") ?? "").trim().slice(0, 40);
    const timezone = String(formData.get("timezone") ?? "").trim();
    const kind = String(formData.get("kind") ?? "");
    const target = student.reminders.find((item) => item.id === id);
    if (!target || title.length < 2 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dueAt) || !timezoneOk(timezone) || !Number.isFinite(reminderInstant(dueAt, timezone)) || !REMINDER_KINDS.has(kind)) {
      redirect("/dashboard/settings?notice=invalid");
    }
    const previousKey = reminderKey(target);
    const next: ProfileReminder = { ...target, title, dueAt, timezone, kind: kind as ProfileReminder["kind"] };
    const duplicate = next.status === "open" && student.reminders.some((item) => item.id !== id && item.status === "open" && reminderKey(item) === reminderKey(next));
    if (duplicate) redirect("/dashboard/settings?notice=duplicate");
    const now = new Date().toISOString();
    student.reminders = student.reminders.map((item) => (item.id === id ? next : item));
    student.reminderQueue = enqueueDelivery(
      cancelDelivery(student.reminderQueue, deliveryIdempotencyKey(previousKey), now),
      { reminderKey: reminderKey(next), now },
    ).queue;
    const edited = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
    if (edited) redirect("/dashboard/settings?notice=save");
    await mirrorReminder(user.id, next, previousKey);
    revalidatePath("/dashboard/settings");
    redirect("/dashboard/settings");
  }
  const target = student.reminders.find((item) => item.id === id);
  if (!target || !["delete", "done", "open"].includes(intent)) redirect("/dashboard/settings?notice=invalid");
  if (intent === "open" && student.reminders.some((item) => item.id !== id && item.status === "open" && reminderKey(item) === reminderKey(target))) {
    redirect("/dashboard/settings?notice=duplicate");
  }
  const targetKey = reminderKey(target);
  const now = new Date().toISOString();
  student.reminders = student.reminders.flatMap((reminder) => {
    if (reminder.id !== id) return [reminder];
    if (intent === "delete") return [];
    return [{ ...reminder, status: intent === "done" ? "done" as const : "open" as const }];
  });
  if (intent === "delete" || intent === "done") {
    student.reminderQueue = cancelDelivery(student.reminderQueue, deliveryIdempotencyKey(targetKey), now);
  } else {
    student.reminderQueue = enqueueDelivery(student.reminderQueue, { reminderKey: targetKey, now }).queue;
  }
  const message = await saveStudentProfile(supabase, user.id, student, current?.student_profile_json);
  if (message) redirect("/dashboard/settings?notice=save");
  if (intent === "delete" || intent === "done") await cancelMirroredReminder(user.id, targetKey);
  else await mirrorReminder(user.id, { ...target, status: "open" });
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings");
}

async function requireActionUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/");
  }
  return { supabase, user };
}

async function loadApplication(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  jobId: string,
) {
  const { data, error } = await supabase
    .from("applications")
    .select("id, status, removed_at")
    .eq("user_id", userId)
    .eq("job_id", jobId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data;
}

async function recordTransition(
  supabase: Awaited<ReturnType<typeof createClient>>,
  input: {
    userId: string;
    applicationId?: string | null;
    jobId?: string | null;
    status: ApplicationStatus;
    source: StatusSource;
    emailEventId?: string | null;
    confidence?: number | null;
    evidence?: Record<string, unknown>;
    clearAppliedAt?: boolean;
    allowSameStatusEvent?: boolean;
  },
) {
  const { data, error } = await supabase.rpc("apply_application_transition", {
    p_user_id: input.userId,
    p_application_id: input.applicationId ?? null,
    p_job_id: input.jobId ?? null,
    p_new_status: input.status,
    p_source: input.source,
    p_email_event_id: input.emailEventId ?? null,
    p_confidence: input.confidence ?? null,
    p_evidence: input.evidence ?? {},
    p_clear_applied_at: input.clearAppliedAt ?? false,
    p_allow_same_status_event: input.allowSameStatusEvent ?? false,
  });
  return { id: typeof data === "string" ? data : null, error: error?.message };
}

function revalidatePipeline() {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/alerts");
  revalidatePath("/dashboard/tracker");
  revalidatePath("/dashboard/live-jobs");
  revalidatePath("/dashboard/mail-agents");
}

export async function removeApplication(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const applicationId = String(formData.get("application_id") ?? "");
  if (!applicationId) {
    return { error: "Choose an application to remove." };
  }
  const { data: existing, error: readError } = await supabase
    .from("applications")
    .select("id, user_id")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) {
    return { error: readError.message };
  }
  if (!existing || !ownsRecord(user.id, existing.user_id)) {
    return { error: "That application is not in your account." };
  }
  const { error } = await supabase
    .from("applications")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", applicationId)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: "Removed from tracker." };
}

export async function restoreApplication(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const applicationId = String(formData.get("application_id") ?? "");
  if (!applicationId) {
    return { error: "Choose an application to restore." };
  }
  const { error } = await supabase
    .from("applications")
    .update({ removed_at: null })
    .eq("id", applicationId)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: "Restored." };
}

export async function saveApplicationNotes(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const applicationId = String(formData.get("application_id") ?? "");
  const notes = String(formData.get("notes") ?? "").trim();
  if (!applicationId) {
    return { error: "Choose an application first." };
  }
  if (notes.length > 2000) {
    return { error: "Notes must be 2,000 characters or fewer." };
  }
  const { error } = await supabase
    .from("applications")
    .update({ notes })
    .eq("id", applicationId)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: "Notes saved." };
}

export async function addManualApplication(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const company = String(formData.get("company") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim();
  if (!company || company.length > 160 || !title || title.length > 180) {
    return { error: "Enter a company and a role title." };
  }
  if (url && !safeApplyUrl(url)) {
    return { error: "The listing link must be an https URL." };
  }
  const { data: tracked, error: trackedError } = await supabase
    .from("applications")
    .select("manual_company, manual_title, jobs(company, title)")
    .eq("user_id", user.id)
    .is("removed_at", null)
    .limit(300);
  if (trackedError) return { error: trackedError.message };
  const existing = (tracked ?? []).map((row) => {
    const job = Array.isArray(row.jobs) ? row.jobs[0] : row.jobs;
    return { company: job?.company || row.manual_company || "", title: job?.title || row.manual_title || "" };
  });
  if (sameTrackedApplication(existing, company, title)) {
    return { error: "You already track this company and role." };
  }
  const recorded = await recordTransition(supabase, {
    userId: user.id,
    status: "saved",
    source: "user_correction",
    evidence: { reason: "added_manually" },
  });
  if (recorded.error || !recorded.id) {
    return { error: recorded.error ?? "The application could not be added." };
  }
  const { error } = await supabase
    .from("applications")
    .update({
      manual_company: company,
      manual_title: title,
      manual_url: url || null,
    })
    .eq("id", recorded.id)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: "Application added." };
}

export async function followOrganization(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const organizationId = String(formData.get("organization_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) {
    return;
  }
  const { error } = await supabase.from("organization_follows").insert({
    user_id: user.id,
    organization_id: organizationId,
  });
  if (error && !/duplicate|23505/i.test(error.message)) {
    throw new Error(error.message);
  }
  revalidatePath("/dashboard/organizations");
  revalidatePath(`/dashboard/organizations/${organizationId}`);
}

export async function unfollowOrganization(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const organizationId = String(formData.get("organization_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) {
    return;
  }
  const { error } = await supabase
    .from("organization_follows")
    .delete()
    .eq("user_id", user.id)
    .eq("organization_id", organizationId);
  if (error) {
    throw new Error(error.message);
  }
  revalidatePath("/dashboard/organizations");
  revalidatePath(`/dashboard/organizations/${organizationId}`);
}

export async function markNoticeRead(formData: FormData) {
  const { supabase, user } = await requireActionUser();
  const noticeId = String(formData.get("notice_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(noticeId)) {
    return;
  }
  const { error } = await supabase
    .from("opportunity_notices")
    .update({ read_at: new Date().toISOString() })
    .eq("id", noticeId)
    .eq("user_id", user.id)
    .is("read_at", null);
  if (error) {
    throw new Error(error.message);
  }
  revalidatePath("/dashboard/alerts");
}

export async function saveReferralContact(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const { supabase, user } = await requireActionUser();
  const applicationId = String(formData.get("application_id") ?? "");
  const contact = String(formData.get("contact") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
    return { error: "Save the opportunity before recording a contact." };
  }
  if (!contact || contact.length > 200) {
    return { error: "Enter a contact you already know, in 200 characters or fewer." };
  }
  if (note.length > 500) {
    return { error: "The note must be 500 characters or fewer." };
  }
  const { data, error: readError } = await supabase
    .from("applications")
    .select("id, notes, user_id")
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) {
    return { error: readError.message };
  }
  if (!data || !ownsRecord(user.id, data.user_id)) {
    return { error: "That application is not in your account." };
  }
  const line = note
    ? `Referral contact (entered by you): ${contact} — ${note}`
    : `Referral contact (entered by you): ${contact}`;
  const next = [data.notes?.trim(), line].filter(Boolean).join("\n");
  if (next.length > 2000) {
    return { error: "Notes are full. Shorten the existing note before adding a contact." };
  }
  const { error } = await supabase
    .from("applications")
    .update({ notes: next })
    .eq("id", applicationId)
    .eq("user_id", user.id);
  if (error) {
    return { error: error.message };
  }
  revalidatePipeline();
  return { saved: true, message: "Contact saved on this application." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
