import { NextResponse } from "next/server";
import { assessIngestAuth, integrationIdOk, MAIL_INGEST_LIMITS, parseIngestRequest } from "@/lib/mail/ingest-auth";
import { openSecret } from "@/lib/mail/integration-secret";
import { saveRecruitingMessages } from "@/lib/mail/save-recruiting";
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

  let results: { message_id: string; disposition: string }[];
  try {
    results = await saveRecruitingMessages(admin, userId, parsed.messages, "apps_script");
  } catch {
    return NextResponse.json({ error: "The update could not be saved." }, { status: 503 });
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
