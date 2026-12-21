import type { ApplicationStatus, MailStage } from "@/lib/types/database";

export type StatusSource =
  | "manual_confirmation"
  | "email_confirmation"
  | "portal_opened"
  | "user_correction"
  | "imported";

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  "saved",
  "started",
  "applied",
  "assessment",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
];

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  saved: "Saved",
  started: "Application started",
  applied: "Applied",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const RANK: Record<ApplicationStatus, number> = {
  saved: 0,
  started: 1,
  applied: 2,
  assessment: 3,
  interview: 4,
  offer: 5,
  rejected: 6,
  withdrawn: 6,
};

export const EMAIL_CONFIRMATION_MIN_CONFIDENCE = 80;

export function statusLabel(status: string) {
  return STATUS_LABEL[status as ApplicationStatus] ?? status;
}

export function safeApplyUrl(value: string | null | undefined) {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

const UNAVAILABLE_POSTINGS = new Set(["closed", "expired", "removed", "paused", "upcoming"]);

export function canStartFromListing(availability?: string | null, listingStatus?: string | null) {
  return !UNAVAILABLE_POSTINGS.has(availability ?? "") && !UNAVAILABLE_POSTINGS.has(listingStatus ?? "");
}

export function portalTransition(current: ApplicationStatus | null) {
  if (current === null || current === "saved") {
    return { status: "started" as const, prompt: true, source: "portal_opened" as const };
  }
  if (current === "started") {
    return { status: null, prompt: true, source: null };
  }
  return { status: null, prompt: false, source: null };
}

export function confirmSubmitted(current: ApplicationStatus) {
  if (current === "saved" || current === "started") {
    return { status: "applied" as const, clearAppliedAt: false };
  }
  return { status: null, clearAppliedAt: false };
}

export function keepStarted(current: ApplicationStatus) {
  return current;
}

export function confirmRecordedSubmission(current: ApplicationStatus) {
  if (current !== "applied") {
    return null;
  }
  return { status: "applied" as const, sameStatusEvent: true };
}

export function revertUnconfirmedApplication(current: ApplicationStatus) {
  if (current !== "applied") {
    return null;
  }
  return { status: "saved" as const, clearAppliedAt: true, source: "user_correction" as const };
}

export function stageChange(current: ApplicationStatus, next: ApplicationStatus) {
  if (current === next) {
    return { status: null, source: "user_correction" as const, clearAppliedAt: false };
  }
  return {
    status: next,
    source: next === "applied" ? ("manual_confirmation" as const) : ("user_correction" as const),
    clearAppliedAt: next === "saved" || next === "started" || next === "withdrawn",
  };
}

export function emailStatusTransition(
  current: ApplicationStatus | null,
  stage: MailStage,
  confidence: number,
): ApplicationStatus | null {
  if (stage === "general_update") {
    return null;
  }
  if (!Number.isFinite(confidence) || confidence < EMAIL_CONFIRMATION_MIN_CONFIDENCE) {
    return null;
  }
  if (current === "withdrawn") {
    return null;
  }
  if (
    (current === "offer" && stage === "rejected") ||
    (current === "rejected" && stage === "offer")
  ) {
    return null;
  }
  if (current === "offer" || current === "rejected") {
    return null;
  }
  if (stage === "rejected") {
    if (current === null || current === "saved" || current === "started") {
      return null;
    }
    return "rejected";
  }
  if (current === null) {
    return stage;
  }
  if (RANK[stage] > RANK[current]) {
    return stage;
  }
  return null;
}

export type CompanyRole = {
  id: string;
  company: string;
  title: string;
};

export function uniqueCompanyRoleMatch<T extends CompanyRole>(
  rows: T[],
  company: string,
  role: string,
) {
  const byCompany = rows.filter((row) => companiesMatch(row.company, company));
  if (byCompany.length === 0) {
    return null;
  }
  const wanted = normalizeName(role);
  if (wanted) {
    const byRole = byCompany.filter((row) => titlesMatch(row.title, wanted));
    return byRole.length === 1 ? byRole[0] : null;
  }
  return byCompany.length === 1 ? byCompany[0] : null;
}

export function companiesMatch(left: string, right: string) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b || a === "unknown company" || b === "unknown company") {
    return false;
  }
  if (a === b) {
    return true;
  }
  if (a.length < 3 || b.length < 3) {
    return false;
  }
  return a.includes(b) || b.includes(a);
}

function titlesMatch(title: string, role: string) {
  const normalizedTitle = normalizeName(title);
  if (!normalizedTitle || !role) {
    return false;
  }
  return normalizedTitle === role || normalizedTitle.includes(role) || role.includes(normalizedTitle);
}

function normalizeName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export type StatusEventView = {
  source: string;
  new_status?: string | null;
  evidence?: { legacy_marker?: string; reason?: string } | null;
};

const REVIEWED_SOURCES = new Set([
  "portal_opened",
  "manual_confirmation",
  "email_confirmation",
  "user_correction",
]);

export function bookmarkStatus(): ApplicationStatus {
  return "saved";
}

export function needsSubmissionReview(status: string, events: StatusEventView[]) {
  if (status !== "applied") {
    return false;
  }
  return !events.some(
    (event) =>
      event.new_status === "applied" &&
      (event.source === "manual_confirmation" || event.source === "email_confirmation"),
  );
}

export function needsHistoryReview(events: StatusEventView[]) {
  const marker = events.some(
    (event) => event.source === "imported" && event.evidence?.legacy_marker === "[[gt:started]]",
  );
  if (!marker) {
    return false;
  }
  return !events.some((event) => REVIEWED_SOURCES.has(event.source));
}

export function legacyMarkerIsConclusive(events: StatusEventView[]) {
  const marker = events.some(
    (event) => event.source === "imported" && event.evidence?.legacy_marker === "[[gt:started]]",
  );
  if (!marker) {
    return false;
  }
  return events.some(
    (event) =>
      event.source === "portal_opened" ||
      event.source === "manual_confirmation" ||
      event.source === "email_confirmation",
  );
}

export function historyReviewDecision(choice: "opened" | "submitted" | "keep") {
  if (choice === "opened") {
    return { status: "started" as const, source: "user_correction" as const, clearAppliedAt: true, sameStatusEvent: false };
  }
  if (choice === "submitted") {
    return { status: "applied" as const, source: "manual_confirmation" as const, clearAppliedAt: false, sameStatusEvent: false };
  }
  return { status: "saved" as const, source: "user_correction" as const, clearAppliedAt: true, sameStatusEvent: true };
}

export function existingApplicationBlocksCreate(existing: { removed: boolean } | null) {
  return Boolean(existing && !existing.removed);
}

export const SOURCE_LABEL: Record<string, string> = {
  manual_confirmation: "You confirmed the submission",
  email_confirmation: "Matched recruitment email",
  portal_opened: "Application site opened",
  user_correction: "Updated by you",
  imported: "Imported record",
};
