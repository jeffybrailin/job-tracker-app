import { reminderInstant } from "./reminders.ts";

const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;
const CLOSED = new Set(["closed", "expired", "removed"]);

export type SavedJobRef = {
  id: string;
  title: string;
  company: string;
  applicationDeadline: string | null;
  availability: string | null;
  listingStatus: string | null;
};

export type SavedApplicationRef = {
  id: string;
  status: string;
  job: SavedJobRef | null;
};

export type SavedClosingRow = {
  applicationId: string;
  jobId: string;
  title: string;
  company: string;
  deadline: string;
};

export type FollowedNotice = {
  id: string;
  summary: string;
  jobId: string | null;
};

export type FollowedJob = {
  id: string;
  title: string;
  company: string;
  discoveredAt: string | null;
};

export type FollowedUpdate = {
  id: string;
  title: string;
  company: string;
  detail: string;
  href: string;
};

export function savedClosingSoon(rows: SavedApplicationRef[], now: number): SavedClosingRow[] {
  const horizon = now + TWO_WEEKS;
  const matches: SavedClosingRow[] = [];
  for (const row of rows) {
    if (row.status !== "saved" || !row.job?.applicationDeadline) {
      continue;
    }
    const deadline = Date.parse(row.job.applicationDeadline);
    if (Number.isNaN(deadline) || deadline < now || deadline > horizon) {
      continue;
    }
    if (row.job.availability && CLOSED.has(row.job.availability)) {
      continue;
    }
    if (row.job.listingStatus && CLOSED.has(row.job.listingStatus)) {
      continue;
    }
    matches.push({
      applicationId: row.id,
      jobId: row.job.id,
      title: row.job.title,
      company: row.job.company,
      deadline: row.job.applicationDeadline,
    });
  }
  return matches.sort((left, right) => Date.parse(left.deadline) - Date.parse(right.deadline)).slice(0, 4);
}

export function followedOrgUpdates(notices: FollowedNotice[], jobs: FollowedJob[], now: number): FollowedUpdate[] {
  const seen = new Set<string>();
  const updates: FollowedUpdate[] = [];
  for (const notice of notices) {
    if (notice.jobId) {
      seen.add(notice.jobId);
    }
    updates.push({
      id: `notice-${notice.id}`,
      title: notice.summary,
      company: "",
      detail: "From an organization you follow",
      href: notice.jobId ? `/dashboard/live-jobs/${notice.jobId}` : "/dashboard/alerts",
    });
  }
  const windowStart = now - TWO_WEEKS;
  for (const job of jobs) {
    if (seen.has(job.id) || updates.length >= 4) {
      continue;
    }
    const discovered = job.discoveredAt ? Date.parse(job.discoveredAt) : Number.NaN;
    if (Number.isNaN(discovered) || discovered < windowStart) {
      continue;
    }
    updates.push({
      id: job.id,
      title: job.title,
      company: job.company,
      detail: "Newly listed",
      href: `/dashboard/live-jobs/${job.id}`,
    });
  }
  return updates.slice(0, 4);
}

export function openRemindersDue(
  reminders: Array<{ id: string; title: string; dueAt: string; status: string; timezone?: string }>,
  now: number,
) {
  const horizon = now + TWO_WEEKS;
  return reminders.flatMap((row) => {
    if (row.status !== "open") return [];
    const due = reminderInstant(row.dueAt, row.timezone);
    return Number.isFinite(due) && due >= now && due <= horizon ? [{ ...row, due }] : [];
  }).sort((left, right) => left.due - right.due).slice(0, 4);
}
