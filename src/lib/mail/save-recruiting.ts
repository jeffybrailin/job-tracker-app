import { safeRecruitingExcerpt } from "./schedule-excerpt";
import { cancelled, roundName, roundTime } from "./rounds";
import { historicalMatch, planRecruitingUpdate, type TrackedApplication } from "./recruiting";
import type { IngestMessage } from "./ingest-auth";
import type { createAdminClient } from "@/lib/supabase/admin";

export type RecruitingSource = "apps_script" | "gmail_oauth";

function eventDeadline(stage: string, category: string | null, text: string, received: string, sender: string) {
  if (cancelled(text)) return null;
  if (stage === "assessment" || stage === "interview" || category === "document_request") {
    return roundTime(text, received, sender);
  }
  return null;
}

/** Invoke only after the caller has authenticated the mailbox owner. */
export async function saveRecruitingMessages(admin: ReturnType<typeof createAdminClient>, userId: string, messages: IngestMessage[], source: RecruitingSource) {
  const { data: applications, error: applicationError } = await admin
    .from("applications")
    .select("id, status, notes, manual_company, manual_title, jobs ( company, title )")
    .eq("user_id", userId)
    .is("removed_at", null)
    .limit(500);
  if (applicationError) {
    throw new Error("Applications could not be read.");
  }
  const tracked = (applications ?? []).map(toTracked);

  const results: { message_id: string; disposition: string }[] = [];
  for (const message of [...messages].sort((a, b) => a.received_at.localeCompare(b.received_at))) {
    const snippet = safeRecruitingExcerpt(message.snippet);
    const text = `${message.subject}\n${snippet}`;
    const planned = planRecruitingUpdate(text, tracked, message.sender);
    const plan = planned.category === "job_alert"
      ? { ...planned, applicationId: null, nextStatus: null, disposition: "review" as const }
      : planned;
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
        deadline_at: eventDeadline(plan.stage, plan.category, text, message.received_at, message.sender),
        confidence_score: plan.confidence,
        agent_trace_json: {
          source,
          received_at: message.received_at,
          thread_id: message.thread_id,
          round: roundName(text),
          cancelled: cancelled(text),
          category: plan.category,
          ...(plan.reference ? { requisition: plan.reference } : {}),
          ...(plan.listings ? { listings: plan.listings, shared_catalog: false } : {}),
          disposition: plan.disposition,
          model: "local",
          parser_version: 2,
          direct_text_checked: source === "gmail_oauth",
        },
      })
      .select("id")
      .single();
    if (eventError) {
      if (eventError.code === "23505") {
        // Parser refresh updates evidence. It does not replay a transition or
        // change an application the user already linked.
        const { data: old, error: readError } = await admin.from("email_events")
          .select("id,application_id,detected_company,detected_role,classified_stage,deadline_at,agent_trace_json")
          .eq("user_id", userId).eq("external_message_id", message.message_id).maybeSingle();
        if (readError) throw new Error("Could not review saved recruitment event.");
        if (old && (old.agent_trace_json?.parser_version !== 2 || source === "gmail_oauth" && !old.agent_trace_json?.direct_text_checked)) {
          const meta = old.agent_trace_json ?? {};
          const stage = old.application_id ? old.classified_stage : plan.stage;
          const category = old.application_id ? meta.category ?? plan.category : plan.category;
          const due = eventDeadline(stage, category, text, message.received_at, message.sender);
          const update = {
            raw_snippet: snippet,
            detected_company: old.detected_company && old.detected_company !== "Unknown company" ? old.detected_company : plan.company || "Unknown company",
            detected_role: old.detected_role || plan.role,
            classified_stage: stage,
            deadline_at: cancelled(text) ? null : due ?? old.deadline_at,
            ...(!old.application_id ? { action_required: plan.action, confidence_score: plan.confidence } : {}),
            agent_trace_json: {
              ...meta,
              source: meta.source === "apps_script" ? "apps_script" : source,
              parser_version: 2,
              direct_text_checked: source === "gmail_oauth" || Boolean(meta.direct_text_checked),
              received_at: message.received_at,
              thread_id: message.thread_id,
              round: roundName(text),
              cancelled: cancelled(text),
              ...(plan.reference ? { requisition: plan.reference } : {}),
              ...(plan.listings && !old.application_id ? { listings: plan.listings, shared_catalog: false } : {}),
              category: old.application_id ? meta.category : plan.category,
            },
          };
          const { error: refreshError } = await admin.from("email_events").update(update).eq("user_id", userId).eq("id", old.id);
          if (refreshError) throw new Error("Could not update saved recruitment evidence.");
          results.push({ message_id: message.message_id, disposition: "refreshed" });
        } else results.push({ message_id: message.message_id, disposition: "duplicate" });
        continue;
      }
      throw new Error("The update could not be saved.");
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
          source,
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
      const reference = plan.reference && !current?.notes.includes("Recruiting reference: " + plan.reference) ? "Recruiting reference: " + plan.reference + "\n" : "";
      const notes = `${reference}${current?.notes ?? ""}\n${line}`.trim().slice(-4000);
      await admin.from("applications").update({ notes }).eq("id", plan.applicationId).eq("user_id", userId);
      if (current) {
        current.notes = notes;
      }
    }
    results.push({ message_id: message.message_id, disposition });
  }

  // Recheck older receipts when new applications have been tracked since import.
  if (tracked.length && tracked.length < 500) await reconcileRecruitingHistory(admin, userId, tracked).catch(() => null);
  return results;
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

export async function reconcileRecruitingHistory(
  client: ReturnType<typeof createAdminClient>,
  userId: string,
  known?: TrackedApplication[],
) {
  let apps = known;
  if (!apps) {
    const {data, error} = await client.from("applications")
      .select("id, status, notes, manual_company, manual_title, jobs ( company, title )")
      .eq("user_id",userId).is("removed_at",null).limit(500);
    if (error || !data || data.length >= 500) throw new Error("Incomplete application data");
    apps = data.map(toTracked);
  }
  const {data, error} = await client.from("email_events")
    .select("id, detected_company, detected_role, confidence_score, agent_trace_json")
    .eq("user_id",userId).is("application_id",null).not("external_message_id","is",null)
    .gte("confidence_score",90).order("created_at",{ascending:false}).limit(200);
  if (error || !data) throw new Error("Could not read recruitment records");
  const groups = new Map<string,string[]>();
  for (const event of data) {
    const id = historicalMatch(event, apps);
    if (id) groups.set(id, [...(groups.get(id) ?? []), event.id]);
  }
  let count = 0;
  for (const [id,ids] of [...groups].slice(0, 12)) {
    const result = await client.from("email_events").update({application_id:id})
      .eq("user_id",userId).is("application_id",null).in("id",ids).select("id");
    if (result.error) throw new Error("Could not save matches");
    count += result.data?.length ?? 0;
  }
  return count;
}
