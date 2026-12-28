import type { ProfileReminder } from "./opportunity.ts";
import { reminderInstant, reminderKey } from "./reminders.ts";
import {
  attemptDelivery,
  claimDue,
  claimMatches,
  replaceDelivery,
  type DeliveryRecord,
  type NotificationPreferences,
} from "./reminder-queue.ts";

type LinkedReminder = Pick<ProfileReminder, "kind" | "title" | "dueAt" | "timezone">;

const DEFAULT_TIMEOUT_MS = 8000;

/** Wall-clock due time in the reminder's zone. A future instant is not ready. */
export function reminderReady(reminder: { dueAt: string; timezone?: string }, nowMs: number) {
  const instant = reminderInstant(reminder.dueAt, reminder.timezone || "UTC");
  return Number.isFinite(instant) && instant <= nowMs;
}

export async function deliverWithTimeout(
  deliver: (record: DeliveryRecord, signal: AbortSignal) => Promise<"in_app" | "sent" | "failed">,
  record: DeliveryRecord,
  timeoutMs: number,
): Promise<"in_app" | "sent" | "failed"> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      deliver(record, controller.signal).catch(() => "failed" as const),
      new Promise<"failed">((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve("failed");
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function releaseForLater(queue: DeliveryRecord[], claimed: DeliveryRecord, nextAttemptAt: string) {
  return replaceDelivery(queue, {
    ...claimed,
    status: "queued",
    claimedAt: null,
    claimExpires: null,
    nextAttemptAt,
    updatedAt: nextAttemptAt,
  });
}

/**
 * Drain due reminder deliveries from one profile snapshot.
 * There is no independent clock. Callers run this while saving a reminder.
 * persist() must store the claim before deliver runs. A false persist skips delivery.
 */
export async function processReminderQueue(input: {
  queue: DeliveryRecord[];
  preferences: NotificationPreferences;
  reminders?: LinkedReminder[];
  nowMs: number;
  timeoutMs?: number;
  persist: (queue: DeliveryRecord[]) => boolean | Promise<boolean>;
  deliver: (record: DeliveryRecord, signal: AbortSignal) => Promise<"in_app" | "sent" | "failed">;
}): Promise<{ queue: DeliveryRecord[]; delivered: number; skipped: number }> {
  let queue = input.queue;
  let delivered = 0;
  let skipped = 0;
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (input.preferences.unsubscribedAt) {
    const now = new Date(input.nowMs).toISOString();
    const stopped = queue.map((item) => (
      item.status === "queued" || item.status === "failed" || item.status === "claimed"
        ? { ...item, status: "unsubscribed" as const, nextAttemptAt: null, claimedAt: null, claimExpires: null, lastError: null, updatedAt: now }
        : item
    ));
    if (!(await input.persist(stopped))) return { queue, delivered: 0, skipped: 0 };
    return { queue: stopped, delivered: 0, skipped: stopped.length };
  }
  const seen = new Set<string>();
  let committed = queue;
  for (let pass = 0; pass < queue.length + 1; pass += 1) {
    const claimed = claimDue(queue, input.nowMs);
    if (!claimed.record || seen.has(claimed.record.idempotencyKey)) break;
    seen.add(claimed.record.idempotencyKey);
    const linked = (input.reminders ?? []).find((item) => reminderKey(item) === claimed.record?.reminderKey);
    if (linked && !reminderReady(linked, input.nowMs)) {
      const instant = reminderInstant(linked.dueAt, linked.timezone);
      const when = Number.isFinite(instant) ? new Date(instant).toISOString() : new Date(input.nowMs + 60_000).toISOString();
      queue = releaseForLater(claimed.queue, claimed.record, when);
      committed = queue;
      skipped += 1;
      continue;
    }
    if (!(await input.persist(claimed.queue)) || !claimMatches(claimed.queue, claimed.record)) {
      return { queue: committed, delivered, skipped };
    }
    const finished = await attemptDelivery(
      claimed.record,
      input.preferences,
      input.nowMs,
      () => deliverWithTimeout(input.deliver, claimed.record as DeliveryRecord, timeoutMs),
    );
    if (finished.status === "sent" || finished.status === "in_app") delivered += 1;
    else skipped += 1;
    queue = replaceDelivery(claimed.queue, finished);
    committed = queue;
    await input.persist(queue);
  }
  return { queue, delivered, skipped };
}
