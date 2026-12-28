export type NotificationPreferences = {
  emailEnabled: boolean;
  unsubscribedAt: string | null;
};

export type DeliveryStatus = "queued" | "in_app" | "sent" | "failed" | "unsubscribed";

export type DeliveryRecord = {
  idempotencyKey: string;
  reminderKey: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  updatedAt: string;
};

const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000];
const STATUSES = new Set<DeliveryStatus>(["queued", "in_app", "sent", "failed", "unsubscribed"]);

export function emptyNotificationPreferences(): NotificationPreferences {
  return { emailEnabled: false, unsubscribedAt: null };
}

export function parseNotificationPreferences(value: unknown): NotificationPreferences {
  if (!value || typeof value !== "object") return emptyNotificationPreferences();
  const row = value as Record<string, unknown>;
  const unsubscribedAt = typeof row.unsubscribedAt === "string" ? row.unsubscribedAt.slice(0, 40) : "";
  const stamp = /^\d{4}-\d{2}-\d{2}T/.test(unsubscribedAt) ? unsubscribedAt : null;
  return { emailEnabled: row.emailEnabled === true && !stamp, unsubscribedAt: stamp };
}

export function parseReminderQueue(value: unknown): DeliveryRecord[] {
  if (!Array.isArray(value)) return [];
  const records: DeliveryRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const idempotencyKey = typeof row.idempotencyKey === "string" ? row.idempotencyKey.slice(0, 180) : "";
    const reminderKey = typeof row.reminderKey === "string" ? row.reminderKey.slice(0, 180) : "";
    const status = typeof row.status === "string" && STATUSES.has(row.status as DeliveryStatus) ? row.status as DeliveryStatus : "queued";
    const attempts = typeof row.attempts === "number" && row.attempts >= 0 && row.attempts < 20 ? Math.floor(row.attempts) : 0;
    if (!idempotencyKey || !reminderKey) continue;
    records.push({
      idempotencyKey,
      reminderKey,
      status,
      attempts,
      nextAttemptAt: typeof row.nextAttemptAt === "string" ? row.nextAttemptAt.slice(0, 40) : null,
      lastError: typeof row.lastError === "string" ? row.lastError.slice(0, 180) : null,
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt.slice(0, 40) : "",
    });
  }
  return records.slice(0, 40);
}

export function enqueueDelivery(queue: DeliveryRecord[], input: { reminderKey: string; now: string }) {
  const idempotencyKey = `delivery:${input.reminderKey}`.slice(0, 180);
  const existing = queue.find((item) => item.idempotencyKey === idempotencyKey);
  if (existing) return { queue, record: existing, duplicate: true };
  const record: DeliveryRecord = {
    idempotencyKey,
    reminderKey: input.reminderKey,
    status: "queued",
    attempts: 0,
    nextAttemptAt: input.now,
    lastError: null,
    updatedAt: input.now,
  };
  return { queue: [record, ...queue].slice(0, 40), record, duplicate: false };
}

export function unsubscribe(now: string): NotificationPreferences {
  return { emailEnabled: false, unsubscribedAt: now };
}

export function replaceDelivery(queue: DeliveryRecord[], record: DeliveryRecord) {
  if (!queue.some((item) => item.idempotencyKey === record.idempotencyKey)) {
    return [record, ...queue].slice(0, 40);
  }
  return queue.map((item) => (item.idempotencyKey === record.idempotencyKey ? record : item));
}

/** One attempt. A finished or unsubscribed record is not sent again. Resend stays off unless the caller returns sent. */
export async function attemptDelivery(
  record: DeliveryRecord,
  preferences: NotificationPreferences,
  nowMs: number,
  deliver: () => Promise<"in_app" | "sent" | "failed">,
): Promise<DeliveryRecord> {
  if (record.status === "sent" || record.status === "in_app" || record.status === "unsubscribed") return record;
  const updatedAt = new Date(nowMs).toISOString();
  if (preferences.unsubscribedAt) {
    return { ...record, status: "unsubscribed", nextAttemptAt: null, lastError: null, updatedAt };
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    return { ...record, status: "failed", nextAttemptAt: null, lastError: record.lastError ?? "retry limit", updatedAt };
  }
  if (record.nextAttemptAt) {
    const due = Date.parse(record.nextAttemptAt);
    if (Number.isFinite(due) && due > nowMs) return record;
  }
  const outcome = await deliver();
  const attempts = record.attempts + 1;
  if (outcome === "sent" || outcome === "in_app") {
    return { ...record, status: outcome, attempts, nextAttemptAt: null, lastError: null, updatedAt };
  }
  const retry = attempts < MAX_ATTEMPTS;
  return {
    ...record,
    status: "failed",
    attempts,
    lastError: "provider rejected the send",
    nextAttemptAt: retry ? new Date(nowMs + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]).toISOString() : null,
    updatedAt,
  };
}
