import type { ProfileReminder } from "./opportunity.ts";
import type { ReminderQueue } from "./reminder-batch.ts";
import { deliveryIdempotencyKey, type NotificationPreferences } from "./reminder-queue.ts";
import { reminderKey } from "./reminders.ts";

export type EmailSchedule = "in_app" | "scheduled" | "pending" | "cancel_pending";

export function emailConsentOn(preferences: NotificationPreferences) {
  return preferences.emailEnabled === true && !preferences.unsubscribedAt;
}

export function emailScheduleLabel(schedule: EmailSchedule | undefined) {
  if (schedule === "scheduled") return "Email scheduled";
  if (schedule === "pending") return "Email not scheduled";
  if (schedule === "cancel_pending") return "Email cancel not confirmed";
  return "Saved in the app";
}

/** Queue success is the only scheduled state. A missing or failed queue never counts as email. */
export async function synchronizeReminder(input: {
  queue: ReminderQueue | null;
  userId: string;
  reminder: Pick<ProfileReminder, "title" | "dueAt" | "timezone" | "kind">;
  previousKey?: string;
  consent: boolean;
  cancelOnly?: boolean;
  now: string;
}): Promise<EmailSchedule> {
  const key = reminderKey(input.reminder);
  if (!input.consent || input.cancelOnly) {
    if (!input.queue) return input.cancelOnly ? "cancel_pending" : "in_app";
    try {
      await input.queue.cancel(input.userId, deliveryIdempotencyKey(input.previousKey ?? key), input.now);
      if (!input.cancelOnly && input.previousKey && input.previousKey !== key) {
        await input.queue.cancel(input.userId, deliveryIdempotencyKey(key), input.now);
      }
      return "in_app";
    } catch {
      return "cancel_pending";
    }
  }
  if (!input.queue) return "pending";
  try {
    const next = {
      userId: input.userId,
      recipient: "",
      reminderKey: key,
      title: input.reminder.title,
      dueAt: input.reminder.dueAt,
      timezone: input.reminder.timezone,
      now: input.now,
    };
    const saved = input.previousKey && input.previousKey !== key
      ? await input.queue.edit({ userId: input.userId, previousKey: input.previousKey, next })
      : await input.queue.enqueue(next);
    return saved.record.id ? "scheduled" : "pending";
  } catch {
    return "pending";
  }
}

export async function synchronizeEmailPreference(input: {
  queue: ReminderQueue | null;
  userId: string;
  emailEnabled: boolean;
  unsubscribedAt: string | null;
  now: string;
}): Promise<"saved" | "unavailable"> {
  if (!input.queue) return "unavailable";
  try {
    await input.queue.setEmailPreference({
      userId: input.userId,
      emailEnabled: input.emailEnabled,
      unsubscribedAt: input.unsubscribedAt,
      now: input.now,
    });
    return "saved";
  } catch {
    return "unavailable";
  }
}
