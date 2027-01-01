import { safeRecruitingExcerpt } from "@/lib/mail/schedule-excerpt";
import { cancelled, roundName, roundTime } from "@/lib/mail/rounds";
import { NextResponse } from "next/server";
import { assessIngestAuth, integrationIdOk, MAIL_INGEST_LIMITS, parseIngestRequest } from "@/lib/mail/ingest-auth";
import { openSecret } from "@/lib/mail/integration-secret";
import { planRecruitingUpdate, type TrackedApplication } from "@/lib/mail/recruiting";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAIL_INGEST_LIMITS.bodyBytes) {
    return NextResponse.json({ error: "The mail payload is too large." }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > MAIL_INGEST_LIMITS.bodyBytes) {
    return NextResponse.json({ error: "The mail payload is too large." }, { status: 413 });
  }

  const integrationId = request.headers.get("x-grow-track-integration") ?? "";
  const timestamp = request.headers.get("x-grow-track-timestamp") ?? "";
  const nonce = request.headers.get("x-grow-track-nonce") ?? "";
  const signature = request.headers.get("x-grow-track-signature") ?? "";
  if (!integrationIdOk(integrationId)) {
    return NextResponse.json({ error: "Unknown integration." }, { status: 401 });
  }

  const keyMaterial = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!keyMaterial) {
    return NextResponse.json({ error: "Mail ingestion is not configured." }, { status: 503 });
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Mail ingestion is not configured." }, { status: 503 });
  }

  const { data: integration, error: integrationError } = await admin
    .from("mail_integrations")
    .select("id, user_id, status, secret_ciphertext")
    .eq("id", integrationId)
    .maybeSingle();
  if (integrationError) {
    return NextResponse.json({ error: "Mail ingestion is unavailable." }, { status: 503 });
  }
  if (!integration || integration.status === "revoked") {
    return NextResponse.json({ error: "Unknown integration." }, { status: 401 });
  }
  const secret = openSecret(String(integration.secret_ciphertext ?? ""), keyMaterial);
  if (!secret) {
    return NextResponse.json({ error: "Unknown integration." }, { status: 401 });
  }

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await admin
    .from("mail_ingest_receipts")
    .select("id", { count: "exact", head: true })
    .eq("integration_id", integration.id)
    .gte("created_at", hourAgo);
  if (countError) {
    return NextResponse.json({ error: "Mail ingestion is unavailable." }, { status: 503 });
  }

  const auth = assessIngestAuth({
    timestamp,
    nonce,
    signature,
    rawBody,
    secret,
    status: integration.status,
    nowMs: Date.now(),
    nonceUsed: false,
    recentRequests: count ?? 0,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = parseIngestRequest(rawBody, Date.now());
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const { error: receiptError } = await admin.from("mail_ingest_receipts").insert({
    integration_id: integration.id,
    user_id: integration.user_id,
    nonce,
  });
  if (receiptError) {
    if (receiptError.code === "23505") {
      return NextResponse.json({ error: "This request was already used." }, { status: 409 });
    }
    return NextResponse.json({ error: "Mail ingestion is unavailable." }, { status: 503 });
  }

  const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  await admin.from("mail_ingest_receipts").delete().eq("integration_id", integration.id).lt("created_at", cutoff);

  const userId = String(integration.user_id);
  if (parsed.kind === "test") {
    const { error } = await admin
      .from("mail_integrations")
      .update({ last_test_at: new Date().toISOString() })
      .eq("id", integration.id)
      .eq("user_id", userId);
    if (error) {
      return NextResponse.json({ error: "The test could not be recorded." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, kind: "test", gmail_connected: false });
  }

  if (parsed.kind === "disconnect") {
    const { error } = await admin
      .from("mail_integrations")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", integration.id)
      .eq("user_id", userId);
    if (error) {
      return NextResponse.json({ error: "The integration could not be revoked." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, kind: "disconnect", gmail_connected: false });
  }

  const { data: applications, error: applicationError } = await admin
    .from("applications")
    .select("id, status, notes, manual_company, manual_title, jobs ( company, title )")
    .eq("user_id", userId)
    .limit(500);
  if (applicationError) {
    return NextResponse.json({ error: "Applications could not be read." }, { status: 503 });
  }
  const tracked = (applications ?? []).map(toTracked);

  const results: { message_id: string; disposition: string }[] = [];
  for (const message of [...parsed.messages].sort((a, b) => a.received_at.localeCompare(b.received_at))) {
    const snippet=safeRecruitingExcerpt(message.snippet);
    const text = `${message.subject}\n${snippet}`;
    const plan = planRecruitingUpdate(text, tracked, message.sender);
    if (plan.disposition === "ignored") {
      results.push({ message_id: message.message_id, disposition: "ignored" });
      continue;
    }
    const { data: event, error: eventError } = await admin
      .from("email_events")
      .insert({
        user_id: userId,
        application_id: plan.applicationId,
        external_message_id: message.message_id,
        sender: message.sender,
        subject: message.subject || "Recruitment email",
        raw_snippet: snippet,
        detected_company: plan.company || "Unknown company",
        detected_role: plan.role,
        classified_stage: plan.stage,
        action_required: plan.action,
        deadline_at: ["assessment", "interview"].includes(plan.stage) ? roundTime(text, message.received_at, message.sender) : null,
        confidence_score: plan.confidence,
        agent_trace_json: {
          source: "apps_script",
          received_at: message.received_at,
          thread_id: message.thread_id,
          round: roundName(text),
          cancelled: cancelled(text),
          category: plan.category,
          ...(plan.reference ? { requisition: plan.reference } : {}),
          disposition: plan.disposition,
          model: "local",
          parser_version: 2,
        },
      })
      .select("id")
      .single();
    if (eventError) {
      if (eventError.code === "23505") {
        results.push({ message_id: message.message_id, disposition: "duplicate" });
        continue;
      }
      return NextResponse.json({ error: "The update could not be saved." }, { status: 503 });
    }

    let disposition = plan.disposition === "linked" ? "linked" : "review";
    if (plan.disposition === "linked" && plan.applicationId && plan.nextStatus && event?.id) {
      const { error: transitionError } = await admin.rpc("apply_application_transition", {
        p_user_id: userId,
        p_application_id: plan.applicationId,
        p_job_id: null,
        p_new_status: plan.nextStatus,
        p_source: "email_confirmation",
        p_email_event_id: event.id,
        p_confidence: plan.confidence,
        p_evidence: {
          company: plan.company,
          role: plan.role,
          stage: plan.stage,
          category: plan.category,
          subject: message.subject,
          source: "apps_script",
        },
        p_clear_applied_at: false,
        p_allow_same_status_event: false,
      });
      if (!transitionError) {
        disposition = "updated";
        const current = tracked.find((item) => item.id === plan.applicationId);
        if (current) {
          current.status = plan.nextStatus;
        }
      }
    }

    if (plan.applicationId) {
      const current = tracked.find((item) => item.id === plan.applicationId);
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
      const line = `[${stamp}] ${plan.category}: ${message.subject}`.slice(0, 240);
      const reference = plan.reference && !current?.notes.includes("Recruiting reference: " + plan.reference) ? "Recruiting reference: "+plan.reference+"\n" : "";
      const notes = `${reference}${current?.notes ?? ""}\n${line}`.trim().slice(-4000);
      await admin.from("applications").update({ notes }).eq("id", plan.applicationId).eq("user_id", userId);
      if (current) {
        current.notes = notes;
      }
    }
    results.push({ message_id: message.message_id, disposition });
  }

  const { error: successError } = await admin
    .from("mail_integrations")
    .update({ last_success_at: new Date().toISOString() })
    .eq("id", integration.id)
    .eq("user_id", userId)
    .eq("status", "active");
  if (successError) {
    return NextResponse.json({ error: "The sync could not be recorded." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, kind: "sync", gmail_connected: false, results });
}

function toTracked(row: {
  id: string;
  status: TrackedApplication["status"];
  notes: string | null;
  manual_company: string | null;
  manual_title: string | null;
  jobs: { company?: string; title?: string } | { company?: string; title?: string }[] | null;
}): TrackedApplication {
  const job = Array.isArray(row.jobs) ? row.jobs[0] : row.jobs;
  return {
    id: row.id,
    status: row.status,
    notes: row.notes ?? "",
    company: job?.company || row.manual_company || "",
    title: job?.title || row.manual_title || "",
  };
}
