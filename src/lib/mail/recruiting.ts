import { cancelled, roundName } from "./rounds.ts";
import { emailStatusTransition, uniqueCompanyRoleMatch } from "../application-status.ts";
import type { ApplicationStatus, MailStage } from "../types/database.ts";

export const RECRUITING_CONFIDENCE = 92;

export const RECRUITING_RULES = [
  {
    category: "rejection",
    stage: "rejected",
    action: "No reply required.",
    changesStatus: true,
    phrases: [
      "not moving forward",
      "will not be moving forward",
      "regret to inform",
      "application was unsuccessful",
    ],
  },
  {
    category: "offer",
    stage: "offer",
    action: "Review the offer details in the original email.",
    changesStatus: true,
    phrases: ["pleased to offer", "delighted to offer", "offer letter", "compensation package"],
  },
  {
    category: "reschedule",
    stage: "interview",
    action: "The interview time changed. Check the new time in the original email.",
    changesStatus: true,
    phrases: ["reschedule", "rescheduled", "new interview time"],
  },
  {
    category: "assessment",
    stage: "assessment",
    action: "Check the assessment deadline in the original email.",
    changesStatus: true,
    phrases: ["online assessment", "hackerrank", "codility", "coding challenge", "assessment link"],
  },
  {
    category: "interview",
    stage: "interview",
    action: "An interview update was found. Open the original email for the time.",
    changesStatus: true,
    phrases: ["interview", "phone screen", "technical round", "schedule a call"],
  },
  {
    category: "application_confirmation",
    stage: "applied",
    action: "Application confirmation saved.",
    changesStatus: true,
    phrases: [
      "application confirmation",
      "application received",
      "thank you for applying",
      "received your application",
      "we have received your application",
    ],
  },
  {
    category: "document_request",
    stage: "general_update",
    action: "A document was requested. Open the original email to see which file.",
    changesStatus: false,
    phrases: ["upload your", "submit your documents", "photo id", "transcript"],
  },
  {
    category: "follow_up",
    stage: "general_update",
    action: "Recruiter follow-up. The application status was left as it is.",
    changesStatus: false,
    phrases: ["following up", "follow up", "just checking in", "wanted to check in"],
  },
] as const;

export type RecruitingCategory = (typeof RECRUITING_RULES)[number]["category"];

export type ClassifiedRecruiting = {
  category: RecruitingCategory;
  stage: MailStage;
  action: string;
  confidence: number;
};

export type TrackedApplication = {
  id: string;
  status: ApplicationStatus;
  company: string;
  title: string;
  notes: string;
};

export type IngestPlan = {
  disposition: "ignored" | "review" | "linked";
  applicationId: string | null;
  nextStatus: ApplicationStatus | null;
  stage: MailStage;
  category: RecruitingCategory | null;
  confidence: number;
  action: string;
  company: string;
  role: string;
};

const CAPITALIZED = "[A-Z][A-Za-z0-9+#/&.-]{0,40}(?: [A-Z][A-Za-z0-9+#/&.-]{0,40}){0,5}";
const COMPANY = "[A-Z][A-Za-z0-9&'’\\-]{1,40}(?: [A-Z][A-Za-z0-9&'’\\-]{1,40}){0,3}";

export function classifyRecruiting(text: string): ClassifiedRecruiting | null {
  const lower = text.toLowerCase();
  const hits = RECRUITING_RULES.filter((rule) => rule.phrases.some((phrase) => lower.includes(phrase)));
  if (cancelled(text) && (hits.length || roundName(text))) {
    return { category: "reschedule", stage: "general_update", action: "Check the cancellation or new schedule in Gmail.", confidence: 60 };
  }
  if (!hits.length && roundName(text) && /\b(?:invited|invitation|attend|shortlisted|assessment|test|scheduled|aptitude|recruitment|hiring|selection)\b/i.test(text)) {
    return { category: "assessment", stage: "assessment", action: "Check this round in Gmail.", confidence: 60 };
  }
  const chosen = hits.find((rule) => rule.changesStatus) ?? hits[0];
  if (!chosen) {
    return null;
  }
  return {
    category: chosen.category,
    stage: chosen.category === "reschedule" && /assessment|aptitude test/i.test(text) ? "assessment" : chosen.stage,
    action: chosen.action,
    confidence: RECRUITING_CONFIDENCE,
  };
}

export function extractExplicitIdentity(text: string) {
  const atPattern = new RegExp(`\\b(${CAPITALIZED}) (?:role|position) at (${COMPANY})`, "g");
  const atMatches = [...text.matchAll(atPattern)];
  const at = atMatches.at(-1);
  if (at) {
    return { role: cleanLabel(at[1] ?? ""), company: cleanLabel(at[2] ?? "") };
  }
  const companyLine = labeledValue(text, "company", COMPANY);
  const roleLine = labeledValue(text, "role|position", CAPITALIZED);
  const applying = valueAfterPhrase(text, "thank you for applying to ", COMPANY);
  const roleOnly = [...text.matchAll(new RegExp(`\\b(${CAPITALIZED}) role\\b`, "g"))].at(-1);
  return {
    company: cleanLabel(companyLine || applying),
    role: cleanLabel(roleLine || roleOnly?.[1] || ""),
  };
}

function labeledValue(text: string, label: string, pattern: string) {
  const match = text.match(new RegExp(`(?:${label})\\s*:\\s*`, "i"));
  if (!match || match.index === undefined) {
    return "";
  }
  return text.slice(match.index + match[0].length).match(new RegExp(`^(${pattern})`))?.[1] ?? "";
}

function valueAfterPhrase(text: string, phrase: string, pattern: string) {
  const at = text.toLowerCase().indexOf(phrase);
  if (at < 0) {
    return "";
  }
  return text.slice(at + phrase.length).match(new RegExp(`^(${pattern})`))?.[1] ?? "";
}

export const PROPOSED_STATUS_LABEL: Record<MailStage, string> = {
  applied: "Application received",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejection",
  general_update: "Ambiguous recruitment update",
};

/** The user must choose one owned application. A review row is never matched by itself. */
export function confirmReviewedEvent(input: {
  eventOwned: boolean;
  alreadyLinked: boolean;
  applicationOwned: boolean;
  currentStatus: ApplicationStatus;
  stage: MailStage;
  confidence: number;
}): { ok: true; nextStatus: ApplicationStatus | null } | { ok: false } {
  if (!input.eventOwned || input.alreadyLinked || !input.applicationOwned) {
    return { ok: false };
  }
  return {
    ok: true,
    nextStatus: emailStatusTransition(input.currentStatus, input.stage, input.confidence),
  };
}

export function planRecruitingUpdate(text: string, applications: TrackedApplication[]): IngestPlan {
  const classified = classifyRecruiting(text);
  if (!classified) {
    return {
      disposition: "ignored",
      applicationId: null,
      nextStatus: null,
      stage: "general_update",
      category: null,
      confidence: 0,
      action: "",
      company: "",
      role: "",
    };
  }
  const identity = extractExplicitIdentity(text);
  const company = identity.company || "Unknown company";
  const match = identity.company && classified.confidence >= 80
    ? uniqueCompanyRoleMatch(
        applications.map((application) => ({
          id: application.id,
          company: application.company,
          title: application.title,
        })),
        identity.company,
        identity.role,
      )
    : null;
  if (!match) {
    return {
      disposition: "review",
      applicationId: null,
      nextStatus: null,
      stage: classified.stage,
      category: classified.category,
      confidence: classified.confidence,
      action: classified.action,
      company,
      role: identity.role,
    };
  }
  const current = applications.find((application) => application.id === match.id);
  return {
    disposition: "linked",
    applicationId: match.id,
    nextStatus: emailStatusTransition(current?.status ?? null, classified.stage, classified.confidence),
    stage: classified.stage,
    category: classified.category,
    confidence: classified.confidence,
    action: classified.action,
    company: identity.company,
    role: identity.role,
  };
}

function cleanLabel(value: string) {
  const cleaned = value.replace(/\s+/g, " ").replace(/[.,;:\s]+$/g, "").trim().slice(0, 80);
  if (/^(the|your|our|this|a|an)$/i.test(cleaned)) {
    return "";
  }
  return cleaned;
}
