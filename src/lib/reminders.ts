import type { ProfileReminder } from "@/lib/opportunity";

const WALL = /^([1-9][0-9]{3})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})$/;
const HOUR = 3600000;
const formatters = new Map<string, Intl.DateTimeFormat>();
const MAX_REMINDERS = 30;

function formatter(timezone: string) {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(timezone)) return null;
  const known = formatters.get(timezone);
  if (known) return known;
  try {
    const value = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    if (formatters.size < 64) formatters.set(timezone, value);
    return value;
  } catch {
    return null;
  }
}

export function timezoneOk(value: string) {
  return Boolean(formatter(value));
}

function localAsUtc(format: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
}

/** Convert the saved wall time in its chosen zone, not the deployment's zone.
 * Missing spring-forward times are invalid. During a fall-back fold choose the earlier occurrence.
 */
export function reminderInstant(value: string, timezone = "UTC") {
  if (value.includes("T") && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return Date.parse(value);
  const match = WALL.exec(value);
  const format = formatter(timezone);
  if (!match || !format) return Number.NaN;
  const [, year, month, day, hour, minute] = match.map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  if (new Date(wall).toISOString().slice(0, 16) !== value) return Number.NaN;
  const candidates = new Set<number>();
  for (const shift of [-36, -12, 0, 12, 36]) {
    const probe = wall + shift * HOUR;
    const instant = wall - (localAsUtc(format, probe) - probe);
    if (localAsUtc(format, instant) === wall) candidates.add(instant);
  }
  return candidates.size ? Math.min(...candidates) : Number.NaN;
}

export function reminderKey(reminder: Pick<ProfileReminder, "kind" | "title" | "dueAt" | "timezone">) {
  const instant = reminderInstant(reminder.dueAt, reminder.timezone);
  return `${reminder.kind}|${reminder.title.trim().toLowerCase()}|${Number.isFinite(instant) ? instant : reminder.dueAt + "|" + reminder.timezone}`;
}

export function addReminder(existing: ProfileReminder[], next: ProfileReminder) {
  const duplicate = existing.some((item) => item.status === "open" && reminderKey(item) === reminderKey(next));
  if (duplicate) return { reminders: existing, error: "duplicate" as const };
  if (existing.length >= MAX_REMINDERS) return { reminders: existing, error: "limit" as const };
  return { reminders: [next, ...existing] };
}
