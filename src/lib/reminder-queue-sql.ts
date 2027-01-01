import type { DeliveryStatus } from "./reminder-queue.ts";
import { deliveryIdempotencyKey } from "./reminder-queue.ts";
import { reminderInstant } from "./reminders.ts";
import type { DurableDelivery, OwnerRecord, ReminderDraft, ReminderQueue } from "./reminder-batch.ts";

export type EnqueueArgs = {
  p_user_id: string;
  p_reminder_key: string;
  p_title: string;
  p_due_at: string;
  p_timezone: string;
  p_idempotency_key: string;
};

export type SettleArgs = {
  p_id: string;
  p_claim_token: string;
  p_status: string;
  p_attempts: number;
  p_next_attempt_at: string | null;
  p_last_error: string | null;
  p_reason: string | null;
};

export type ReminderSqlExecutor = {
  enqueue(args: EnqueueArgs): Promise<unknown>;
  cancel(args: { p_user_id: string; p_idempotency_key: string }): Promise<unknown>;
  unsubscribe(args: { p_user_id: string }): Promise<unknown>;
  replace(args: {
    p_user_id: string;
    p_previous_key: string;
    p_reminder_key: string;
    p_title: string;
    p_due_at: string;
    p_timezone: string;
  }): Promise<unknown>;
  setEmailPreference(args: { p_user_id: string; p_email_enabled: boolean; p_unsubscribed_at: string | null }): Promise<unknown>;
  consent(userId: string): Promise<boolean>;
  claim(args: { batch_size: number; worker: string }): Promise<unknown>;
  settle(args: SettleArgs): Promise<unknown>;
  accountEmail(userId: string): Promise<string | null>;
};

const STATUSES = new Set<DeliveryStatus>(["queued", "claimed", "in_app", "sent", "failed", "unsubscribed", "cancelled"]);

function asRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  }
  if (data && typeof data === "object") return [data as Record<string, unknown>];
  return [];
}

function text(value: unknown) {
  if (typeof value === "string") return value;
  return "";
}

function stamp(value: unknown) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return null;
}

export function deliveryFromRow(row: Record<string, unknown>): DurableDelivery {
  const status = text(row.status);
  const due = stamp(row.due_at) ?? text(row.due_at);
  return {
    id: text(row.id),
    userId: text(row.user_id),
    recipient: text(row.recipient),
    title: text(row.title),
    dueAt: due,
    timezone: text(row.timezone) || "UTC",
    idempotencyKey: text(row.idempotency_key),
    reminderKey: text(row.reminder_key),
    status: STATUSES.has(status as DeliveryStatus) ? status as DeliveryStatus : "queued",
    attempts: typeof row.attempts === "number" ? row.attempts : Number(row.attempts ?? 0) || 0,
    nextAttemptAt: stamp(row.next_attempt_at),
    lastError: typeof row.last_error === "string" ? row.last_error : null,
    updatedAt: stamp(row.updated_at) ?? new Date(0).toISOString(),
    claimedAt: stamp(row.claimed_at),
    claimExpires: stamp(row.claim_expires),
    claimToken: stamp(row.claim_token) ?? (typeof row.claim_token === "string" ? row.claim_token : null),
  };
}

/** Server queue over the reminder SQL functions. The recipient argument is never forwarded. */
export function createSqlReminderQueue(executor: ReminderSqlExecutor, queue = "supabase"): ReminderQueue {
  const owners = new Map<string, OwnerRecord>();
  const store: ReminderQueue = {
    queue,
    owners,
    async enqueue(draft: ReminderDraft) {
      const instant = reminderInstant(draft.dueAt, draft.timezone || "UTC");
      if (!Number.isFinite(instant)) throw new Error("invalid reminder instant");
      const rows = asRows(await executor.enqueue({
        p_user_id: draft.userId,
        p_reminder_key: draft.reminderKey,
        p_title: draft.title,
        p_due_at: new Date(instant).toISOString(),
        p_timezone: draft.timezone || "UTC",
        p_idempotency_key: deliveryIdempotencyKey(draft.reminderKey),
      }));
      const record = deliveryFromRow(rows[0] ?? {});
      return { record, duplicate: false };
    },
    async cancel(userId, idempotencyKey) {
      const rows = asRows(await executor.cancel({ p_user_id: userId, p_idempotency_key: idempotencyKey }));
      return rows[0] ? deliveryFromRow(rows[0]) : null;
    },
    async unsubscribe(userId, now) {
      await store.setEmailPreference({ userId, emailEnabled: false, unsubscribedAt: now, now });
    },
    async setEmailPreference(input) {
      await executor.setEmailPreference({
        p_user_id: input.userId,
        p_email_enabled: input.emailEnabled,
        p_unsubscribed_at: input.unsubscribedAt,
      });
      const owner = owners.get(input.userId);
      owners.set(input.userId, {
        userId: input.userId,
        recipient: owner?.recipient ?? "",
        emailEnabled: input.emailEnabled && !input.unsubscribedAt,
        unsubscribedAt: input.unsubscribedAt,
      });
    },
    async edit(input) {
      const instant = reminderInstant(input.next.dueAt, input.next.timezone || "UTC");
      if (!Number.isFinite(instant)) throw new Error("invalid reminder instant");
      const rows = asRows(await executor.replace({
        p_user_id: input.userId,
        p_previous_key: input.previousKey,
        p_reminder_key: input.next.reminderKey,
        p_title: input.next.title,
        p_due_at: new Date(instant).toISOString(),
        p_timezone: input.next.timezone || "UTC",
      }));
      return { record: deliveryFromRow(rows[0] ?? {}), duplicate: false };
    },
    async confirmConsent(userId) {
      const allowed = await executor.consent(userId);
      const owner = owners.get(userId);
      if (owner) owners.set(userId, { ...owner, emailEnabled: allowed, unsubscribedAt: allowed ? null : owner.unsubscribedAt });
      return allowed;
    },
    async claim(_nowMs, limit, workerId) {
      const rows = asRows(await executor.claim({ batch_size: limit, worker: workerId })).map(deliveryFromRow);
      for (const row of rows) {
        const email = await executor.accountEmail(row.userId);
        const previous = owners.get(row.userId);
        owners.set(row.userId, {
          userId: row.userId,
          recipient: email ?? "",
          unsubscribedAt: previous?.unsubscribedAt ?? null,
        });
      }
      return rows;
    },
    async save(record, reason) {
      if (!record.id || !record.claimToken) return false;
      try {
        const rows = asRows(await executor.settle({
          p_id: record.id,
          p_claim_token: record.claimToken,
          p_status: record.status,
          p_attempts: record.attempts,
          p_next_attempt_at: record.nextAttemptAt,
          p_last_error: record.lastError,
          p_reason: reason,
        }));
        return rows.length > 0;
      } catch {
        return false;
      }
    },
  };
  return store;
}
