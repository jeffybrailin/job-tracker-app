import { cancelled, roundName, roundTime } from "./rounds";
import { planRecruitingUpdate, type TrackedApplication } from "./recruiting";
import type { IngestMessage } from "./ingest-auth";
import type { createAdminClient } from "@/lib/supabase/admin";

export type RecruitingSource = "apps_script" | "gmail_oauth";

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
    const text = `${message.subject}\n${message.snippet}`;
    const plan = planRecruitingUpdate(text, tracked);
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
        raw_snippet: message.snippet.slice(0, 400),
        detected_company: plan.company || "Unknown company",
        detected_role: plan.role,
        classified_stage: plan.stage,
        action_required: plan.action,
        deadline_at: ["assessment", "interview"].includes(plan.stage) ? roundTime(text, message.received_at) : null,
        confidence_score: plan.confidence,
        agent_trace_json: {
          source,
          received_at: message.received_at,
          thread_id: message.thread_id,
          round: roundName(text),
          cancelled: cancelled(text),
          category: plan.category,
          disposition: plan.disposition,
          model: "local",
        },
      })
      .select("id")
      .single();
    if (eventError) {
      if (eventError.code === "23505") {
        results.push({ message_id: message.message_id, disposition: "duplicate" });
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
      const notes = `${current?.notes ?? ""}\n${line}`.trim().slice(-4000);
      await admin.from("applications").update({ notes }).eq("id", plan.applicationId).eq("user_id", userId);
      if (current) {
        current.notes = notes;
      }
    }
    results.push({ message_id: message.message_id, disposition });
  }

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
