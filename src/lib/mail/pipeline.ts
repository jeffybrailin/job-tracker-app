import type { SupabaseClient } from "@supabase/supabase-js";
import { emailStatusTransition, uniqueCompanyRoleMatch } from "@/lib/application-status";
import { type AuthorizeAiAttempt } from "@/lib/ai-provider";
import { aiAttemptBudget } from "@/lib/ai-budget";
import { geminiJson } from "@/lib/gemini";
import type { ApplicationStatus, MailStage } from "@/lib/types/database";

export type MailInput = {
  sender?: string;
  subject?: string;
  text: string;
};

export type AgentStep = {
  agent: "Extractor" | "Classifier" | "Pipeline Sync";
  latency_ms: number;
  confidence: number;
  summary: string;
};

type Extracted = {
  company: string;
  role_title: string;
  recruiter_or_sender: string;
  received_date: string;
};

type Classified = {
  stage: MailStage;
  action_required: string;
  deadline_at: string | null;
  confidence: number;
};

const STAGES = new Set<MailStage>([
  "applied",
  "assessment",
  "interview",
  "offer",
  "rejected",
  "general_update",
]);

const COMPANIES = [
  "Amazon",
  "Razorpay",
  "Atlassian",
  "Stripe",
  "Freshworks",
  "Swiggy",
  "Flipkart",
  "Google",
  "Microsoft",
  "Zoho",
  "Postman",
  "BrowserStack",
  "CRED",
  "Groww",
  "Chargebee",
];

export async function runMailPipeline(
  supabase: SupabaseClient,
  userId: string,
  input: MailInput,
  options: { applyStatus?: boolean; useAi?: boolean } = {},
) {
  const raw = [input.subject, input.sender, input.text].filter(Boolean).join("\n").slice(0, 12000);
  if (raw.trim().length < 20) {
    throw new Error("Paste a fuller email before running the agents.");
  }

  const steps: AgentStep[] = [];
  const authorizeAttempt = aiAttemptBudget(userId);
  const extracted = await step("Extractor", () => extractEntities(raw, input, options.useAi === true, authorizeAttempt));
  steps.push(extracted.trace);

  const classified = await step("Classifier", () => classifyEmail(raw, extracted.value, options.useAi === true, authorizeAttempt));
  steps.push(classified.trace);

  const synced = await step("Pipeline Sync", () =>
    planMailSync(supabase, userId, input, extracted.value, classified.value, options.applyStatus === true),
  );
  steps.push(synced.trace);

  const plan = synced.value;
  const snippet = raw.replace(/\s+/g, " ").trim().slice(0, 500);
  const { data, error } = await supabase
    .from("email_events")
    .insert({
      user_id: userId,
      application_id: plan.applicationId,
      sender: extracted.value.recruiter_or_sender,
      subject: (input.subject || raw.split("\n")[0] || "Job email").slice(0, 180),
      raw_snippet: snippet,
      detected_company: extracted.value.company,
      detected_role: extracted.value.role_title,
      classified_stage: classified.value.stage,
      action_required: classified.value.action_required,
      deadline_at: classified.value.deadline_at,
      confidence_score: classified.value.confidence,
      agent_trace_json: {
        model: options.useAi && process.env.GEMINI_API_KEY ? "local_with_ai_optional" : "local",
        steps,
      },
    })
    .select("id, classified_stage, detected_company, detected_role, action_required, deadline_at, confidence_score")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  let applicationId = plan.applicationId;
  let status = plan.currentStatus;
  let created = false;
  let changed = false;

  if (plan.nextStatus) {
    const { data: transitionId, error: transitionError } = await supabase.rpc(
      "apply_application_transition",
      {
        p_user_id: userId,
        p_application_id: plan.applicationId,
        p_job_id: plan.jobId,
        p_new_status: plan.nextStatus,
        p_source: "email_confirmation",
        p_email_event_id: data.id,
        p_confidence: classified.value.confidence,
        p_evidence: plan.evidence,
        p_clear_applied_at: false,
        p_allow_same_status_event: false,
      },
    );
    if (transitionError) {
      throw new Error(transitionError.message);
    }
    applicationId = typeof transitionId === "string" ? transitionId : applicationId;
    status = plan.nextStatus;
    created = plan.applicationId === null;
    changed = true;
    if (created && applicationId) {
      const { error: linkError } = await supabase
        .from("email_events")
        .update({ application_id: applicationId })
        .eq("id", data.id)
        .eq("user_id", userId);
      if (linkError) {
        throw new Error(linkError.message);
      }
    }
  }

  if (applicationId && plan.notes) {
    const { error: notesError } = await supabase
      .from("applications")
      .update({ notes: plan.notes })
      .eq("id", applicationId)
      .eq("user_id", userId);
    if (notesError) {
      throw new Error(notesError.message);
    }
  }

  return {
    steps,
    event: data,
    application: applicationId
      ? {
          id: applicationId,
          status: status ?? "saved",
          created,
          changed,
        }
      : null,
  };
}

async function step<T extends { confidence: number; summary: string }>(
  agent: AgentStep["agent"],
  run: () => Promise<T>,
) {
  const started = performance.now();
  const value = await run();
  return {
    value,
    trace: {
      agent,
      latency_ms: Math.max(1, Math.round(performance.now() - started)),
      confidence: value.confidence,
      summary: value.summary,
    } satisfies AgentStep,
  };
}

async function extractEntities(raw: string, input: MailInput, useAi: boolean, authorizeAttempt: AuthorizeAiAttempt): Promise<Extracted & { confidence: number; summary: string }> {
  const local = localExtract(raw, input);
  try {
    const parsed = useAi ? await geminiJson(
      `Extract JSON with keys company, role_title, recruiter_or_sender, received_date.
Use empty strings when unknown. received_date must be ISO-8601 or empty. Do not invent a company that is not in the email.`,
      raw, authorizeAttempt,
    ) : null;
    if (parsed) {
      const company = text(parsed.company) || local.company;
      const role = text(parsed.role_title) || local.role_title;
      const sender = text(parsed.recruiter_or_sender) || local.recruiter_or_sender;
      const received = text(parsed.received_date) || local.received_date;
      return {
        company,
        role_title: role,
        recruiter_or_sender: sender,
        received_date: received,
        confidence: 93,
        summary: `${company}${role ? ` · ${role}` : ""}`,
      };
    }
  } catch {
    // The local extractor still produces a trace the console can show.
  }
  return {
    ...local,
    confidence: 84,
    summary: `${local.company}${local.role_title ? ` · ${local.role_title}` : ""}`,
  };
}

function localExtract(raw: string, input: MailInput): Extracted {
  const companyLine = raw.match(/company\s*:\s*([^\n]+)/i)?.[1]?.trim();
  const known = COMPANIES.find((name) => raw.toLowerCase().includes(name.toLowerCase()));
  const roleLine = raw.match(/(?:role|position)\s*:\s*([^\n]+)/i)?.[1]?.trim();
  const roleGuess = raw.match(
    /\b(SDE(?:\s*I{1,3})?|Software Engineer|Frontend Engineer|Backend Engineer|Product Designer|Data Scientist)\b/i,
  )?.[0];
  const sender =
    input.sender?.trim() ||
    raw.match(/from\s*:\s*([^\n]+)/i)?.[1]?.trim() ||
    "";
  return {
    company: companyLine || known || "Unknown company",
    role_title: roleLine || roleGuess || "",
    recruiter_or_sender: sender,
    received_date: new Date().toISOString(),
  };
}

async function classifyEmail(
  raw: string,
  extracted: Extracted,
  useAi: boolean,
  authorizeAttempt: AuthorizeAiAttempt,
): Promise<Classified & { summary: string }> {
  const local = localClassify(raw);
  try {
    const parsed = useAi ? await geminiJson(
      `Classify this recruiting email. Return JSON:
{"stage":"applied|assessment|interview|offer|rejected|general_update","action_required":"","deadline_at":"","confidence":90}
applied = application received. assessment = OA, HackerRank, or Codility. interview = scheduling a round. offer = an offer. rejected = a rejection. deadline_at is ISO-8601 or empty. Do not invent a deadline that is not stated.`,
      raw, authorizeAttempt,
    ) : null;
    if (parsed) {
      const stage = STAGES.has(parsed.stage as MailStage) ? (parsed.stage as MailStage) : local.stage;
      const deadline = text(parsed.deadline_at);
      return {
        stage,
        action_required: text(parsed.action_required) || local.action_required,
        deadline_at: deadline ? safeDate(deadline) : local.deadline_at,
        confidence: clamp(Number(parsed.confidence) || 90),
        summary: `${extracted.company} · ${stage}${text(parsed.action_required) ? ` · ${text(parsed.action_required)}` : ""}`,
      };
    }
  } catch {
    // Local rules cover the sample inbox.
  }
  return {
    ...local,
    summary: `${extracted.company} · ${local.stage}${local.action_required ? ` · ${local.action_required}` : ""}`,
  };
}

function localClassify(raw: string): Classified {
  const lower = raw.toLowerCase();
  let stage: MailStage = "general_update";
  if (/not moving forward|will not be moving|regret to|unfortunately|unsuccessful/.test(lower)) {
    stage = "rejected";
  } else if (/offer letter|pleased to offer|delighted to offer|compensation package/.test(lower)) {
    stage = "offer";
  } else if (/hackerrank|codility|online assessment|\boa\b|assessment link|coding challenge/.test(lower)) {
    stage = "assessment";
  } else if (/interview|schedule a call|technical round|phone screen/.test(lower)) {
    stage = "interview";
  } else if (/application received|thank you for applying|received your application/.test(lower)) {
    stage = "applied";
  }

  let action = "";
  if (stage === "assessment") {
    action = "Check the assessment deadline in the original email.";
  } else if (stage === "interview") {
    action = "Reply with times for the technical round.";
  } else if (stage === "offer") {
    action = "Review the offer details.";
  } else if (stage === "rejected") {
    action = "No reply required.";
  }

  const deadline_at = null;
  return { stage, action_required: action, deadline_at, confidence: 86 };
}

async function planMailSync(
  supabase: SupabaseClient,
  userId: string,
  input: MailInput,
  extracted: Extracted,
  classified: Classified,
  applyStatus: boolean,
) {
  const company = extracted.company.replace(/[%_]/g, "");
  const [{ data: applications, error: appError }, { data: events, error: eventError }, { data: jobs, error: jobError }] =
    await Promise.all([
      supabase
        .from("applications")
        .select("id, status, notes, job_id, jobs ( company, title )")
        .eq("user_id", userId),
      supabase
        .from("email_events")
        .select("application_id, detected_company, detected_role")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      extracted.company === "Unknown company"
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("jobs")
            .select("id, company, title")
            .ilike("company", `%${company}%`)
            .neq("source_ats", "mail")
            .limit(25),
    ]);

  const error = appError ?? eventError ?? jobError;
  if (error) {
    throw new Error(error.message);
  }

  const prior = new Map<string, { company: string; role: string }>();
  for (const event of events ?? []) {
    if (event.application_id && !prior.has(event.application_id)) {
      prior.set(event.application_id, {
        company: event.detected_company ?? "",
        role: event.detected_role ?? "",
      });
    }
  }

  const applicationRows = (applications ?? []).map((row) => {
    const job = firstRecord(row.jobs);
    const memory = prior.get(row.id);
    return {
      id: row.id as string,
      status: row.status as ApplicationStatus,
      notes: String(row.notes ?? ""),
      company: job?.company || memory?.company || "",
      title: job?.title || memory?.role || "",
    };
  });
  const matchedApplication = uniqueCompanyRoleMatch(applicationRows, extracted.company, extracted.role_title);
  const jobRows = (jobs ?? []).map((row) => ({
    id: String(row.id),
    company: String(row.company ?? ""),
    title: String(row.title ?? ""),
  }));
  const matchedJob =
    jobRows.length >= 25 ? null : uniqueCompanyRoleMatch(jobRows, extracted.company, extracted.role_title);
  const nextStatus = applyStatus ? emailStatusTransition(
    matchedApplication?.status ?? null,
    classified.stage,
    classified.confidence,
  ) : null;
  const canCreate = !matchedApplication && nextStatus !== null && matchedJob !== null;
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const subject = (input.subject || "Job email").slice(0, 140);
  const line = `[${stamp}] ${classified.stage}: ${subject}${classified.action_required ? ` — ${classified.action_required}` : ""}`;
  const notes = matchedApplication ? `${matchedApplication.notes}\n${line}`.trim().slice(-4000) : line;
  const evidence = {
    company: extracted.company,
    role: extracted.role_title,
    stage: classified.stage,
    subject,
  };

  if (matchedApplication) {
    return {
      applicationId: matchedApplication.id,
      jobId: null as string | null,
      currentStatus: matchedApplication.status,
      nextStatus: nextStatus === matchedApplication.status ? null : nextStatus,
      notes: applyStatus ? notes : null,
      evidence,
      confidence: classified.confidence,
      summary: nextStatus
        ? `Matched ${extracted.company} and moved it to ${nextStatus}.`
        : `Matched ${extracted.company}. The application status was left as it is.`,
    };
  }

  if (canCreate && matchedJob && nextStatus) {
    return {
      applicationId: null,
      jobId: matchedJob.id,
      currentStatus: null,
      nextStatus,
      notes,
      evidence,
      confidence: classified.confidence,
      summary: `Matched one ${extracted.company} role and recorded ${nextStatus}.`,
    };
  }

  return {
    applicationId: null,
    jobId: null,
    currentStatus: null,
    nextStatus: null,
    notes: null,
    evidence,
    confidence: classified.confidence,
    summary: `Saved the email for ${extracted.company}. It did not match one application, so no status changed.`,
  };
}

function firstRecord(value: unknown): { company?: string; title?: string } | null {
  if (!value) {
    return null;
  }
  if (Array.isArray(value)) {
    return (value[0] as { company?: string; title?: string }) ?? null;
  }
  return value as { company?: string; title?: string };
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function safeDate(value: string) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function clamp(value: number) {
  if (!Number.isFinite(value)) {
    return 90;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}
