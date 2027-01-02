import type { NextRequest } from "next/server";
import { gmailContext, privateJson, attachGrant, clearGrant } from "@/lib/mail/gmail-http";
import { GmailApiError, refreshAccess, listRecruitingIds, getRecruitingMessage } from "@/lib/mail/gmail-api";
import { addSyncCounts, emptyCounters, syncDue, GMAIL_SCAN_VERSION } from "@/lib/mail/gmail-oauth";
import { saveRecruitingMessages } from "@/lib/mail/save-recruiting";
import { createAdminClient } from "@/lib/supabase/admin";
import type { IngestMessage } from "@/lib/mail/ingest-auth";

export const maxDuration = 60;
const SYNC_ERROR = "Gmail sync could not finish. Try again shortly.";

async function onceMore<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof GmailApiError && error.reconnect) throw error;
    return await fn();
  }
}

export async function POST(request: NextRequest) {
  const { cfg, userId, error, grant, allowed } = await gmailContext(request, true);
  if (error || !cfg || !userId) return error ?? privateJson({ error: "Unavailable" }, 503);
  if (!allowed) return privateJson({ connected: false, error: "Direct Gmail connection is in a restricted test rollout." }, 403);
  if (!grant) return privateJson({ connected: false });
  const now = Date.now();
  const manual = request.headers.get("x-grow-track-sync") === "manual";
  if (grant.scanVersion !== GMAIL_SCAN_VERSION) {
    grant.scanVersion = GMAIL_SCAN_VERSION;
    grant.pageToken = undefined;
    grant.scanAfter = undefined;
    grant.scanBefore = undefined;
    grant.scanWatermark = undefined;
    grant.lastAttempt = 0;
    grant.counters = emptyCounters();
  }
  if (!syncDue(grant, manual, now)) {
    return privateJson({
      connected: true,
      skipped: true,
      more: !!grant.pageToken,
      lastSuccess: grant.lastSuccess || null,
      counters: grant.counters ?? emptyCounters(),
    });
  }
  grant.lastAttempt = now;
  try {
    // The cookie is bound to this Supabase user and this origin. It is not a shared mailbox credential.
    const tokens = await onceMore(() => refreshAccess(cfg, grant.refreshToken));
    if (tokens.refresh_token) grant.refreshToken = tokens.refresh_token;
    const scanBefore = grant.scanBefore ?? now;
    const scanAfter = grant.scanAfter ?? Math.max(now - 119 * 86400000, (grant.scanWatermark ?? 0) - 2 * 86400000);
    const { ids, nextPageToken } = await onceMore(() => listRecruitingIds(tokens.access_token, {
      after: scanAfter,
      before: scanBefore,
      pageToken: grant.pageToken,
    }));
    const admin = createAdminClient();
    let unseen = ids;
    if (ids.length) {
      const { data, error: readError } = await admin.from("email_events")
        .select("external_message_id,agent_trace_json,classified_stage,deadline_at,detected_company,detected_role")
        .eq("user_id", userId)
        .in("external_message_id", ids);
      if (readError) throw new Error("Could not read saved messages");
      const existing = new Set((data ?? []).filter((row) => {
        const meta = row.agent_trace_json;
        if (meta?.parser_version !== 2) return false;
        const missing = (!row.detected_company || row.detected_company === "Unknown company" ||
          (row.classified_stage === "applied" && !row.detected_role) ||
          (["assessment", "interview"].includes(row.classified_stage) && !row.deadline_at));
        return meta.source === "gmail_oauth" || meta.direct_text_checked || !missing;
      }).map((row) => row.external_message_id));
      unseen = ids.filter((id) => !existing.has(id));
    }
    const messages: IngestMessage[] = [];
    const batch = unseen.slice(0, 10);
    for (let i = 0; i < batch.length; i += 5) {
      const group = await onceMore(() => Promise.all(batch.slice(i, i + 5).map((id) => getRecruitingMessage(tokens.access_token, id, now))));
      messages.push(...group.filter((message): message is IngestMessage => message !== null));
    }
    const results = messages.length ? await saveRecruitingMessages(admin, userId, messages, "gmail_oauth") : [];
    grant.lastSuccess = Date.now();
    grant.counters = addSyncCounts(grant.counters, {
      listed: ids.length,
      alreadyStored: ids.length - unseen.length,
      unreadable: unseen.length - messages.length,
      results,
    });
    grant.pageToken = nextPageToken;
    grant.scanAfter = nextPageToken ? scanAfter : undefined;
    grant.scanBefore = nextPageToken ? scanBefore : undefined;
    if (!nextPageToken) grant.scanWatermark = scanBefore;
    return attachGrant(privateJson({
      connected: true,
      imported: results.filter((row) => row.disposition !== "ignored" && row.disposition !== "duplicate").length,
      more: !!nextPageToken,
      lastSuccess: grant.lastSuccess,
      counters: grant.counters,
    }), cfg, grant);
  } catch (e) {
    if (e instanceof GmailApiError && e.reconnect) {
      return clearGrant(privateJson({ connected: false, error: "Gmail permission expired. Connect again." }, 401), cfg);
    }
    // An expired provider page token restarts on the next run. Saved message ids stay unique.
    grant.pageToken = undefined;
    grant.scanAfter = undefined;
    grant.scanBefore = undefined;
    grant.counters = { ...(grant.counters ?? emptyCounters()), lastError: SYNC_ERROR };
    return attachGrant(privateJson({ connected: true, error: SYNC_ERROR, counters: grant.counters }, 503), cfg, grant);
  }
}
