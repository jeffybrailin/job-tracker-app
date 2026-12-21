import type { ProfileReminder } from "@/lib/opportunity";

export function reminderKey(reminder: Pick<ProfileReminder, "kind" | "title" | "dueAt">) {
  return `${reminder.kind}|${reminder.title.trim().toLowerCase()}|${reminder.dueAt.slice(0, 16)}`;
}

export function addReminder(existing: ProfileReminder[], next: ProfileReminder) {
  const duplicate = existing.some((item) => item.status === "open" && reminderKey(item) === reminderKey(next));
  if (duplicate) {
    return { reminders: existing, error: "An open reminder with the same title and time already exists." };
  }
  return { reminders: [next, ...existing].slice(0, 30) };
}

export function timezoneOk(value: string) {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
