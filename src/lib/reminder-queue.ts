export type NotificationPreferences = {
  emailEnabled: boolean;
  unsubscribedAt: string | null;
};

export type DeliveryStatus = "queued" | "claimed" | "in_app" | "sent" | "failed" | "unsubscribed" | "cancelled";

export type DeliveryRecord = {
  idempotencyKey: string;
  reminderKey: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  updatedAt: string;
  claimedAt?: string | null;
  claimExpires?: string | null;
};

const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000];
const STATUSES = new Set<DeliveryStatus>(["queued", "claimed", "in_app", "sent", "failed", "unsubscribed", "cancelled"]);
const PENDING = new Set<DeliveryStatus>(["queued", "claimed", "failed"]);
const CLAIM_LEASE_MS = 2 * 60 * 1000;

export function compactQueue(queue: DeliveryRecord[], cap = 40): DeliveryRecord[] {
  const pending = queue.filter((item) => PENDING.has(item.status) && (item.status !== "failed" || item.nextAttemptAt || item.attempts < MAX_ATTEMPTS));
  const finished = queue.filter((item) => !pending.includes(item));
  if (pending.length >= cap) return pending;
  return [...pending, ...finished.slice(0, cap - pending.length)];
}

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
      claimedAt: typeof row.claimedAt === "string" ? row.claimedAt.slice(0, 40) : null,
      claimExpires: typeof row.claimExpires === "string" ? row.claimExpires.slice(0, 40) : null,
    });
  }
  return compactQueue(records);
}

export function deliveryIdempotencyKey(reminderKey: string) {
  return `delivery:${reminderKey}`.slice(0, 180);
}

export function enqueueDelivery(queue: DeliveryRecord[], input: { reminderKey: string; now: string }) {
  const idempotencyKey = deliveryIdempotencyKey(input.reminderKey);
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
  return { queue: compactQueue([record, ...queue]), record, duplicate: false };
}

export function unsubscribe(now: string): NotificationPreferences {
  return { emailEnabled: false, unsubscribedAt: now };
}

export function replaceDelivery(queue: DeliveryRecord[], record: DeliveryRecord) {
  if (!queue.some((item) => item.idempotencyKey === record.idempotencyKey)) {
    return compactQueue([record, ...queue]);
  }
  return compactQueue(queue.map((item) => (item.idempotencyKey === record.idempotencyKey ? record : item)));
}

export function cancelDelivery(queue: DeliveryRecord[], idempotencyKey: string, now: string) {
  return compactQueue(queue.map((item) => (
    item.idempotencyKey === idempotencyKey
      ? { ...item, status: "cancelled" as const, nextAttemptAt: null, claimedAt: null, claimExpires: null, updatedAt: now }
      : item
  )));
}

export function claimDue(queue: DeliveryRecord[], nowMs: number, leaseMs = CLAIM_LEASE_MS) {
  const now = new Date(nowMs).toISOString();
  const index = queue.findIndex((item) => {
    if (item.status !== "queued" && item.status !== "failed") return false;
    if (item.attempts >= MAX_ATTEMPTS && !item.nextAttemptAt) return false;
    if (item.nextAttemptAt) {
      const due = Date.parse(item.nextAttemptAt);
      if (Number.isFinite(due) && due > nowMs) return false;
    }
    const expires = Date.parse(item.claimExpires ?? "");
    return !Number.isFinite(expires) || expires <= nowMs;
  });
  if (index < 0) return { queue, record: null };
  const record: DeliveryRecord = {
    ...queue[index],
    status: "claimed",
    claimedAt: now,
    claimExpires: new Date(nowMs + leaseMs).toISOString(),
    updatedAt: now,
  };
  const next = queue.slice();
  next[index] = record;
  return { queue: next, record };
}

export function claimMatches(stored: DeliveryRecord[], claimed: DeliveryRecord) {
  const row = stored.find((item) => item.idempotencyKey === claimed.idempotencyKey);
  return Boolean(row && row.status === "claimed" && row.claimedAt === claimed.claimedAt);
}

/** One attempt. A finished or unsubscribed record is not sent again. Resend stays off unless the caller returns sent. */
export async function attemptDelivery(
  record: DeliveryRecord,
  preferences: NotificationPreferences,
  nowMs: number,
  deliver: () => Promise<"in_app" | "sent" | "failed">,
): Promise<DeliveryRecord> {
  if (record.status === "sent" || record.status === "in_app" || record.status === "unsubscribed" || record.status === "cancelled") return record;
  const updatedAt = new Date(nowMs).toISOString();
  if (record.status === "claimed") {
    const expires = Date.parse(record.claimExpires ?? "");
    if (!Number.isFinite(expires) || expires <= nowMs) {
      return { ...record, status: "failed", lastError: "claim expired", nextAttemptAt: updatedAt, claimedAt: null, claimExpires: null, updatedAt };
    }
  }
  if (preferences.unsubscribedAt) {
    return { ...record, status: "unsubscribed", nextAttemptAt: null, lastError: null, claimedAt: null, claimExpires: null, updatedAt };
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
    return { ...record, status: outcome, attempts, nextAttemptAt: null, lastError: null, claimedAt: null, claimExpires: null, updatedAt };
  }
  const retry = attempts < MAX_ATTEMPTS;
  return {
    ...record,
    status: "failed",
    attempts,
    lastError: "provider rejected the send",
    nextAttemptAt: retry ? new Date(nowMs + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]).toISOString() : null,
    claimedAt: null,
    claimExpires: null,
    updatedAt,
  };
}
