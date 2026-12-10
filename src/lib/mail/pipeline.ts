import type { SupabaseClient } from "@supabase/supabase-js";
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
) {
  const raw = [input.subject, input.sender, input.text].filter(Boolean).join("\n").slice(0, 12000);
  if (raw.trim().length < 20) {
    throw new Error("Paste a fuller email before running the agents.");
  }

  const steps: AgentStep[] = [];
  const extracted = await step("Extractor", () => extractEntities(raw, input));
  steps.push(extracted.trace);

  const classified = await step("Classifier", () => classifyEmail(raw, extracted.value));
  steps.push(classified.trace);

  const synced = await step("Pipeline Sync", () =>
    reconcile(supabase, userId, input, extracted.value, classified.value),
  );
  steps.push(synced.trace);

  const snippet = raw.replace(/\s+/g, " ").trim().slice(0, 500);
  const { data, error } = await supabase
    .from("email_events")
    .insert({
      user_id: userId,
      application_id: synced.value.applicationId,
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
        model: process.env.GEMINI_API_KEY ? "gemini-2.5-flash" : "local",
        steps,
      },
    })
    .select("id, classified_stage, detected_company, detected_role, action_required, deadline_at, confidence_score")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return {
    steps,
    event: data,
    application: {
      id: synced.value.applicationId,
      status: synced.value.status,
      created: synced.value.created,
    },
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

async function extractEntities(raw: string, input: MailInput): Promise<Extracted & { confidence: number; summary: string }> {
  const local = localExtract(raw, input);
  try {
    const parsed = await geminiJson(
      `Extract JSON with keys company, role_title, recruiter_or_sender, received_date.
Use empty strings when unknown. received_date must be ISO-8601 or empty. Do not invent a company that is not in the email.`,
      raw,
    );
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
): Promise<Classified & { summary: string }> {
  const local = localClassify(raw);
  try {
    const parsed = await geminiJson(
      `Classify this recruiting email. Return JSON:
{"stage":"applied|assessment|interview|offer|rejected|general_update","action_required":"","deadline_at":"","confidence":90}
applied = application received. assessment = OA, HackerRank, or Codility. interview = scheduling a round. offer = an offer. rejected = a rejection. deadline_at is ISO-8601 or empty. Do not invent a deadline that is not stated.`,
      raw,
    );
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
    action = /48/.test(lower) ? "Complete HackerRank within 48h" : "Complete the assessment before it expires.";
  } else if (stage === "interview") {
    action = "Reply with times for the technical round.";
  } else if (stage === "offer") {
    action = "Review the offer details.";
  } else if (stage === "rejected") {
    action = "No reply required.";
  }

  const within = lower.match(/within\s+(\d+)\s*h(?:ours?)?/);
  const deadline_at = within
    ? new Date(Date.now() + Number(within[1]) * 3_600_000).toISOString()
    : /48\s*h|48 hours/.test(lower)
      ? new Date(Date.now() + 48 * 3_600_000).toISOString()
      : null;

  return { stage, action_required: action, deadline_at, confidence: 86 };
}

async function reconcile(
  supabase: SupabaseClient,
  userId: string,
  input: MailInput,
  extracted: Extracted,
  classified: Classified,
) {
  const [{ data: applications, error: appError }, { data: events, error: eventError }, { data: jobs, error: jobError }] =
    await Promise.all([
      supabase
        .from("applications")
        .select("id, status, notes, applied_at, job_id, jobs ( company, title )")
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
            .ilike("company", `%${extracted.company.replace(/[%_]/g, "")}%`)
            .neq("source_ats", "mail")
            .limit(8),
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

  const existing = (applications ?? []).find((row) => {
    const job = firstRecord(row.jobs);
    const memory = prior.get(row.id);
    return (
      companyMatch(extracted.company, job?.company ?? "") ||
      companyMatch(extracted.company, memory?.company ?? "")
    );
  });

  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const subject = (input.subject || "Job email").slice(0, 140);
  const line = `[${stamp}] ${classified.stage}: ${subject}${classified.action_required ? ` — ${classified.action_required}` : ""}`;
  const nextStatus: ApplicationStatus =
    classified.stage === "general_update" ? "saved" : classified.stage;

  if (existing) {
    const status = classified.stage === "general_update" ? existing.status : nextStatus;
    const notes = `${existing.notes ?? ""}\n${line}`.trim().slice(-4000);
    const { error: updateError } = await supabase
      .from("applications")
      .update({
        status,
        notes,
        applied_at:
          status === "applied" && !existing.applied_at ? new Date().toISOString() : existing.applied_at,
      })
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (updateError) {
      throw new Error(updateError.message);
    }
    return {
      applicationId: existing.id as string,
      status: status as ApplicationStatus,
      created: false,
      confidence: 91,
      summary: `Updated ${extracted.company} to ${status}.`,
    };
  }

  const job = (jobs ?? []).find((row) => companyMatch(extracted.company, row.company ?? "")) ?? jobs?.[0];
  const { data: createdRow, error: insertError } = await supabase
    .from("applications")
    .insert({
      user_id: userId,
      job_id: job?.id ?? null,
      status: nextStatus,
      notes: line,
      applied_at: nextStatus === "applied" ? new Date().toISOString() : null,
    })
    .select("id, status")
    .single();
  if (insertError) {
    throw new Error(insertError.message);
  }
  return {
    applicationId: createdRow.id as string,
    status: createdRow.status as ApplicationStatus,
    created: true,
    confidence: 88,
    summary: `Opened a ${nextStatus} card for ${extracted.company}.`,
  };
}

function companyMatch(left: string, right: string) {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b || a === "unknown company" || b === "unknown company") {
    return false;
  }
  return a === b || a.includes(b) || b.includes(a);
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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
