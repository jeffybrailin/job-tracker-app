import { timingSafeEqual } from "node:crypto";
import { deliverReminder } from "./reminder-delivery.ts";
import { attemptDelivery, type DeliveryRecord, type NotificationPreferences } from "./reminder-queue.ts";
import { reminderInstant } from "./reminders.ts";
import { reminderReady, reminderWorkerEnabled } from "./reminder-worker.ts";

const CLAIM_LEASE_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const DEFAULT_BATCH = 20;
const MAX_BATCH = 50;

export type DurableDelivery = DeliveryRecord & {
  userId: string;
  recipient: string;
  title: string;
  dueAt: string;
  timezone: string;
};

export type DeliveryEvent = {
  idempotencyKey: string;
  userId: string;
  status: string;
  reason: string | null;
  at: string;
};

export type OwnerRecord = {
  userId: string;
  recipient: string;
  unsubscribedAt: string | null;
};

export type ReminderBatchResult = {
  processed: number;
  delivered: number;
  skipped: number;
  failed: number;
};

type Draft = {
  userId: string;
  recipient: string;
  reminderKey: string;
  title: string;
  dueAt: string;
  timezone: string;
  now: string;
};

function sameRecipient(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function clampBatch(limit: number | undefined) {
  if (!Number.isFinite(limit)) return DEFAULT_BATCH;
  return Math.min(MAX_BATCH, Math.max(1, Math.floor(limit as number)));
}

/** Bearer secret of at least 16 characters. A mismatch is unauthorized, not the old placeholder refusal. */
export function reminderWorkerAuthorized(authorization: string | null | undefined, secret: string | undefined) {
  if (!secret || secret.length < 16) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization ?? "");
  if (expected.length !== given.length) return false;
  return timingSafeEqual(expected, given);
}

export function reminderWorkerDecision(input: {
  enabled: boolean;
  authorization: string | null;
  secret: string | undefined;
  queueConnected: boolean;
}) {
  if (!input.enabled) return { status: 200 as const };
  if (!reminderWorkerAuthorized(input.authorization, input.secret)) return { status: 401 as const, error: "unauthorized" };
  if (!input.queueConnected) return { status: 503 as const, error: "queue_unavailable" };
  return { status: 200 as const };
}

/**
 * In-memory stand-in for claim_reminder_deliveries (FOR UPDATE SKIP LOCKED).
 * The mutex is the fixture equivalent of a row lock. It is not hosted persistence.
 */
export class MemoryReminderStore {
  readonly rows: DurableDelivery[] = [];
  readonly events: DeliveryEvent[] = [];
  readonly owners = new Map<string, OwnerRecord>();
  private tail: Promise<void> = Promise.resolve();

  private exclusive<T>(work: () => T): Promise<T> {
    const run = this.tail.then(work, work);
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }

  registerOwner(owner: OwnerRecord) {
    this.owners.set(owner.userId, owner);
  }

  note(row: Pick<DurableDelivery, "idempotencyKey" | "userId">, status: string, reason: string | null, at: string) {
    this.events.push({ idempotencyKey: row.idempotencyKey, userId: row.userId, status, reason, at });
  }

  async enqueue(draft: Draft): Promise<{ record: DurableDelivery; duplicate: boolean }> {
    return this.exclusive(() => {
      const idempotencyKey = `delivery:${draft.reminderKey}`.slice(0, 180);
      const existing = this.rows.find((item) => item.userId === draft.userId && item.idempotencyKey === idempotencyKey);
      if (existing) return { record: existing, duplicate: true };
      const record: DurableDelivery = {
        userId: draft.userId,
        recipient: draft.recipient,
        title: draft.title,
        dueAt: draft.dueAt,
        timezone: draft.timezone,
        idempotencyKey,
        reminderKey: draft.reminderKey,
        status: "queued",
        attempts: 0,
        nextAttemptAt: draft.now,
        lastError: null,
        updatedAt: draft.now,
        claimedAt: null,
        claimExpires: null,
      };
      this.rows.push(record);
      this.note(record, "queued", null, draft.now);
      return { record, duplicate: false };
    });
  }

  async cancel(userId: string, idempotencyKey: string, now: string) {
    return this.exclusive(() => {
      const row = this.rows.find((item) => item.userId === userId && item.idempotencyKey === idempotencyKey);
      if (!row || row.status === "sent" || row.status === "in_app" || row.status === "cancelled") return row ?? null;
      row.status = "cancelled";
      row.nextAttemptAt = null;
      row.claimedAt = null;
      row.claimExpires = null;
      row.updatedAt = now;
      this.note(row, "cancelled", "cancelled", now);
      return row;
    });
  }

  async unsubscribe(userId: string, now: string) {
    return this.exclusive(() => {
      const owner = this.owners.get(userId);
      if (owner) this.owners.set(userId, { ...owner, unsubscribedAt: now });
      for (const row of this.rows) {
        if (row.userId !== userId) continue;
        if (row.status !== "queued" && row.status !== "failed" && row.status !== "claimed") continue;
        row.status = "unsubscribed";
        row.nextAttemptAt = null;
        row.claimedAt = null;
        row.claimExpires = null;
        row.lastError = null;
        row.updatedAt = now;
        this.note(row, "unsubscribed", "unsubscribed", now);
      }
    });
  }

  /** A title edit changes the reminder key, so the previous delivery is cancelled and a new one is queued. */
  async edit(input: { userId: string; previousKey: string; next: Draft }) {
    await this.cancel(input.userId, `delivery:${input.previousKey}`.slice(0, 180), input.next.now);
    return this.enqueue(input.next);
  }

  async claim(nowMs: number, limit: number, workerId: string): Promise<DurableDelivery[]> {
    return this.exclusive(() => {
      const now = new Date(nowMs).toISOString();
      const lease = new Date(nowMs + CLAIM_LEASE_MS).toISOString();
      for (const row of this.rows) {
        if (row.status !== "claimed") continue;
        const expires = Date.parse(row.claimExpires ?? "");
        if (Number.isFinite(expires) && expires > nowMs) continue;
        row.status = "failed";
        row.nextAttemptAt = now;
        row.claimedAt = null;
        row.claimExpires = null;
        row.lastError = row.lastError ?? "claim expired";
        row.updatedAt = now;
        this.note(row, "failed", "claim expired", now);
      }
      const due = this.rows.filter((row) => {
        if (row.status !== "queued" && row.status !== "failed") return false;
        if (row.attempts >= MAX_ATTEMPTS) return false;
        if (row.nextAttemptAt) {
          const at = Date.parse(row.nextAttemptAt);
          if (Number.isFinite(at) && at > nowMs) return false;
        }
        return true;
      });
      due.sort((left, right) => (left.nextAttemptAt ?? "").localeCompare(right.nextAttemptAt ?? ""));
      const claimed = due.slice(0, clampBatch(limit));
      for (const row of claimed) {
        row.status = "claimed";
        row.claimedAt = now;
        row.claimExpires = lease;
        row.updatedAt = now;
        row.lastError = row.lastError;
        this.note(row, "claimed", workerId, now);
      }
      return claimed.map((row) => ({ ...row }));
    });
  }

  async save(record: DurableDelivery, reason: string | null) {
    return this.exclusive(() => {
      const row = this.rows.find((item) => item.userId === record.userId && item.idempotencyKey === record.idempotencyKey);
      if (!row) return;
      Object.assign(row, record);
      this.note(row, record.status, reason, record.updatedAt);
    });
  }
}

export async function runReminderBatch(input: {
  store: MemoryReminderStore;
  nowMs: number;
  limit?: number;
  workerId: string;
  deliver: (row: DurableDelivery) => Promise<"in_app" | "sent" | "failed">;
}): Promise<ReminderBatchResult> {
  const claimed = await input.store.claim(input.nowMs, clampBatch(input.limit), input.workerId);
  const result: ReminderBatchResult = { processed: 0, delivered: 0, skipped: 0, failed: 0 };
  for (const claimedRow of claimed) {
    result.processed += 1;
    const owner = input.store.owners.get(claimedRow.userId);
    const now = new Date(input.nowMs).toISOString();
    if (!owner || !sameRecipient(owner.recipient, claimedRow.recipient)) {
      const rejected: DurableDelivery = {
        ...claimedRow,
        status: "failed",
        attempts: MAX_ATTEMPTS,
        nextAttemptAt: null,
        lastError: "recipient not owned",
        claimedAt: null,
        claimExpires: null,
        updatedAt: now,
      };
      await input.store.save(rejected, "recipient not owned");
      result.failed += 1;
      continue;
    }
    if (owner.unsubscribedAt) {
      const stopped: DurableDelivery = {
        ...claimedRow,
        status: "unsubscribed",
        nextAttemptAt: null,
        lastError: null,
        claimedAt: null,
        claimExpires: null,
        updatedAt: now,
      };
      await input.store.save(stopped, "unsubscribed");
      result.skipped += 1;
      continue;
    }
    if (!reminderReady(claimedRow, input.nowMs)) {
      const instant = reminderInstant(claimedRow.dueAt, claimedRow.timezone || "UTC");
      const nextAttemptAt = Number.isFinite(instant) ? new Date(instant).toISOString() : new Date(input.nowMs + 60_000).toISOString();
      const waiting: DurableDelivery = {
        ...claimedRow,
        status: "queued",
        nextAttemptAt,
        claimedAt: null,
        claimExpires: null,
        updatedAt: now,
      };
      await input.store.save(waiting, "not due");
      result.skipped += 1;
      continue;
    }
    const preferences: NotificationPreferences = { emailEnabled: false, unsubscribedAt: owner.unsubscribedAt };
    let sends = 0;
    const finished = await attemptDelivery(claimedRow, preferences, input.nowMs, async () => {
      sends += 1;
      try {
        return await input.deliver(claimedRow);
      } catch {
        return "failed";
      }
    });
    if (finished.status === "sent" || finished.status === "in_app") {
      if (sends === 0) result.skipped += 1;
      else result.delivered += 1;
    } else if (finished.status === "unsubscribed" || finished.status === "cancelled") {
      result.skipped += 1;
    } else {
      result.failed += 1;
    }
    await input.store.save(finished as DurableDelivery, finished.lastError);
  }
  return result;
}

function json(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Disabled by default. An enabled call without the worker secret is 401.
 * An enabled call with no connected queue store is 503 and does not send mail.
 * The store argument is the fixture or a future applied migration. This module does not open a hosted connection.
 */
export async function handleReminderWorker(request: Request, options?: {
  env?: Record<string, string | undefined>;
  store?: MemoryReminderStore | null;
  nowMs?: number;
  deliver?: (row: DurableDelivery) => Promise<"in_app" | "sent" | "failed">;
}) {
  const env = options?.env ?? process.env;
  const enabled = reminderWorkerEnabled(env);
  const store = options?.store === undefined ? null : options.store;
  const decision = reminderWorkerDecision({
    enabled,
    authorization: request.headers.get("authorization"),
    secret: env.GROW_TRACK_REMINDER_WORKER_SECRET,
    queueConnected: store !== null,
  });
  if (!enabled) return json({ enabled: false, processed: 0, persisted: false }, 200);
  if (decision.status === 401) return json({ enabled: true, processed: 0, persisted: false, error: "unauthorized" }, 401);
  if (!store || decision.status === 503) {
    return json({ enabled: true, processed: 0, persisted: false, error: "queue_unavailable" }, 503);
  }
  let requested = DEFAULT_BATCH;
  try {
    const body = await request.json() as { limit?: unknown };
    if (typeof body?.limit === "number") requested = body.limit;
  } catch {
    requested = DEFAULT_BATCH;
  }
  const result = await runReminderBatch({
    store,
    nowMs: options?.nowMs ?? Date.now(),
    limit: requested,
    workerId: "http",
    deliver: options?.deliver ?? ((row) => deliverReminder({
      to: row.recipient,
      title: row.title,
      dueAt: row.dueAt,
      timezone: row.timezone,
      idempotencyKey: row.idempotencyKey,
      env: {
        RESEND_API_KEY: env.RESEND_API_KEY,
        REMINDER_FROM_EMAIL: env.REMINDER_FROM_EMAIL,
      },
    })),
  });
  return json({
    enabled: true,
    processed: result.processed,
    persisted: true,
    queue: "fixture",
    delivered: result.delivered,
    skipped: result.skipped,
    failed: result.failed,
  }, 200);
}
