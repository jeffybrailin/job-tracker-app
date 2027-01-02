import { nonSelection } from "./schedule-excerpt.ts";
import { cancelled, roundName } from "./rounds.ts";
import { companiesMatch, emailStatusTransition, uniqueCompanyRoleMatch } from "../application-status.ts";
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
      "decided to move forward with other candidates",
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
    phrases: ["online assessment", "hackerrank", "hackerearth", "codility", "shl assessment", "coding challenge", "assessment link", "aptitude test", "written test", "coding test", "online test", "assessment round", "communication assessment", "language assessment", "coding assessment", "assessment test", "spoken language assessment"],
  },
  {
    category: "interview",
    stage: "interview",
    action: "An interview update was found. Open the original email for the time.",
    changesStatus: true,
    phrases: ["interview", "phone screen", "technical round", "schedule a call", "hr round", "group discussion", "technical discussion"],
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
      "application submitted",
      "successfully submitted your ibm job application",
      "your ibm application",
      "application has been submitted successfully",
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
    phrases: ["following up", "follow up", "just checking in", "wanted to check in", "application: next steps", "application next steps"],
  },
  {
    category: "shortlist",
    stage: "general_update",
    action: "A shortlist update was found. The application stage was left unchanged.",
    changesStatus: false,
    phrases: ["shortlisted"],
  },
  {
    category: "placement_notice",
    stage: "general_update",
    action: "A placement update was found. Confirm the company and role before treating it as an application.",
    changesStatus: false,
    phrases: ["placement drive", "campus placement", "campus recruitment", "placement cell"],
  },
] as const;

export type RecruitingCategory = (typeof RECRUITING_RULES)[number]["category"] | "job_alert";

export type AlertListing = {
  company: string;
  title: string;
  location: string;
  applyUrl: string;
  publishedAt: string | null;
  source: string;
};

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
  reference?: string;
  listings?: AlertListing[];
};

const CAPITALIZED = "[A-Z][A-Za-z0-9+#/&.-]{0,40}(?: [A-Z][A-Za-z0-9+#/&.-]{0,40}){0,5}";
const COMPANY = "[A-Z][A-Za-z0-9&'’\\-]{1,40}(?: [A-Z][A-Za-z0-9&'’\\-]{1,40}){0,3}";

const ALERT_DOMAINS = ["linkedin.com", "naukri.com", "indeed.com", "internshala.com", "unstop.com", "wellfound.com", "angel.co"];
const ALERT_PHRASES = [
  "job alert",
  "jobs you may be interested in",
  "jobs you might be interested in",
  "new jobs for you",
  "jobs for you",
  "recommended jobs",
  "jobs matching",
  "new job matches",
  "job recommendations",
];
const RECEIPT_PHRASES = [
  "thank you for applying",
  "application received",
  "received your application",
  "we have received your application",
  "application submitted",
  "successfully submitted",
  "application confirmation",
  "your application was sent",
];

function alertDomain(sender: string) {
  const domain = senderDomain(sender);
  return ALERT_DOMAINS.some((item) => domain === item || domain.endsWith("." + item));
}

/** A recommendation is not an application receipt. */
export function jobAlert(text: string, sender = "") {
  const lower = text.toLowerCase();
  if (RECEIPT_PHRASES.some((phrase) => lower.includes(phrase))) return false;
  if (/\b(?:interview|assessment|offer letter|not moving forward|regret to inform)\b/.test(lower)) return false;
  const phrase = ALERT_PHRASES.some((item) => lower.includes(item));
  if (alertDomain(sender) && phrase) return true;
  return phrase && /linkedin|naukri|indeed|internshala|unstop|wellfound/i.test(`${text}\n${sender}`);
}

function labeledLine(text: string, label: string) {
  const match = text.match(new RegExp(`(?:^|\\n)\\s*(?:${label})\\s*:\\s*([^\\n]{2,120})`, "i"));
  return match ? cleanLabel(match[1] ?? "") : "";
}

function explicitPostedDay(text: string) {
  const match = text.match(/\bposted(?:\s+on)?\s*:\s*(\d{4}-\d{2}-\d{2})\b/i);
  if (!match?.[1]) return null;
  const [year, month, day] = match[1].split("-").map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;
  return match[1];
}

function jobLink(raw: string) {
  const url = raw.replace(/[),.;]+$/g, "");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return "";
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  if (path.includes("unsubscribe") || path.includes("/comm/") || path.startsWith("/e/")) return "";
  const board = ["linkedin.com", "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "workable.com", "teamtailor.com", "recruitee.com", "personio.de", "personio.com"];
  const known = board.some((item) => host === item || host.endsWith("." + item));
  if (known && (host.endsWith("linkedin.com") ? path.includes("/jobs/") : true)) return url.slice(0, 500);
  if (path.includes("/jobs") || path.includes("/careers") || path.includes("/job/")) return url.slice(0, 500);
  return "";
}

/** Copies only labeled fields and job links. Missing fields stay empty. */
export function extractAlertListings(text: string, sender = ""): AlertListing[] {
  const company = labeledLine(text, "company|employer");
  const title = labeledLine(text, "title|role|position");
  const location = labeledLine(text, "location");
  const publishedAt = explicitPostedDay(text);
  const links = [...new Set([...text.matchAll(/https:\/\/[^\s<>"']+/gi)].map((match) => jobLink(match[0])).filter(Boolean))].slice(0, 20);
  const sourceFor = (url: string) => {
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (host.endsWith("linkedin.com")) return "linkedin";
      if (host.endsWith("naukri.com")) return "naukri";
      if (host.endsWith("indeed.com")) return "indeed";
      if (host.endsWith("internshala.com")) return "internshala";
      if (host.endsWith("unstop.com")) return "unstop";
      if (host.endsWith("wellfound.com") || host.endsWith("angel.co")) return "wellfound";
    } catch {
      return "email_alert";
    }
    return alertDomain(sender) ? senderDomain(sender) : "email_alert";
  };
  if (links.length === 0) {
    if (!company && !title && !location) return [];
    return [{ company, title, location, applyUrl: "", publishedAt, source: alertDomain(sender) ? senderDomain(sender) : "email_alert" }];
  }
  const single = links.length === 1;
  return links.map((applyUrl) => ({
    company: single ? company : "",
    title: single ? title : "",
    location: single ? location : "",
    applyUrl,
    publishedAt: single ? publishedAt : null,
    source: sourceFor(applyUrl),
  }));
}

export function classifyRecruiting(text: string, sender = ""): ClassifiedRecruiting | null {
  const lower = text.toLowerCase();
  if (nonSelection(text)) return { category: "rejection", stage: "rejected", action: "No reply required.", confidence: RECRUITING_CONFIDENCE };
  if (jobAlert(text, sender)) {
    return {
      category: "job_alert",
      stage: "general_update",
      action: "Job alert saved privately. This does not mark anything as applied.",
      confidence: 70,
    };
  }
  const hits = RECRUITING_RULES.filter((rule) => rule.phrases.some((phrase) => lower.includes(phrase)));
  if (cancelled(text) && (hits.length || roundName(text))) {
    return { category: "reschedule", stage: "general_update", action: "Check the cancellation or new schedule in Gmail.", confidence: 60 };
  }
  if (!hits.length && roundName(text) && /\b(?:invited|invitation|attend|shortlisted|assessment|test|scheduled|aptitude|recruitment|hiring|selection|reporting)\b/i.test(text)) {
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
    confidence: chosen.category === "placement_notice" ? 60 : RECRUITING_CONFIDENCE,
  };
}

const NAMED_EMPLOYERS = [
  { company: "DeltaX", domains: ["deltax.com"], pattern: /\bDeltaX\b/i, fromSubject: true },
  { company: "IBM", domains: ["ibm.com"], pattern: /\bIBM\b/i, fromSubject: true },
  { company: "Capgemini", domains: ["capgemini.com", "joinsuperset.com"], pattern: /\bCapgemini\b/i, fromSubject: true },
  { company: "TCS", domains: ["tcs.com", "tcs.in"], pattern: /\bTCS\b|\bTata Consultancy Services\b/i, fromSubject: true },
  { company: "Infosys", domains: ["infosys.com"], pattern: /\bInfosys\b/i, fromSubject: true },
  { company: "Zoho", domains: ["zoho.com", "zohocorp.com"], pattern: /\bZoho\b/i, fromSubject: true },
  { company: "Accenture", domains: ["accenture.com"], pattern: /\bAccenture\b/i, fromSubject: true },
  { company: "Cognizant", domains: ["cognizant.com"], pattern: /\bCognizant\b/i, fromSubject: true },
  { company: "HackerRank", domains: ["hackerrank.com"], pattern: /\bHackerRank\b/i, fromSubject: false },
  { company: "HackerEarth", domains: ["hackerearth.com"], pattern: /\bHackerEarth\b/i, fromSubject: false },
  { company: "SHL", domains: ["shl.com"], pattern: /\bSHL\b/i, fromSubject: false },
  { company: "Superset", domains: ["joinsuperset.com"], pattern: /\bSuperset\b/i, fromSubject: false },
] as const;

function onDomain(sender: string, domains: readonly string[]) {
  return domains.some((domain) => new RegExp(`@(?:[a-z0-9-]+\\.)*${domain.replace(/\./g, "\\.")}$`, "i").test(sender.trim()));
}

function nestedSender(text: string) {
  return text.match(/\bFrom:\s*(?:[^<\n]*<)?([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})>?/i)?.[1] ?? "";
}

function subjectLine(text: string) {
  return (text.split("\n", 1)[0] ?? "").trim().replace(/^(?:(?:fwd|fw|re)\s*:\s*)+/i, "");
}

/** Match a provider template on any line, including a receipt buried under a forward banner. */
function lineMatch(text: string, pattern: RegExp) {
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^(?:>\s*)+/, "").replace(/^(?:(?:fwd|fw|re)\s*:\s*)+/i, "");
    const match = line.match(pattern);
    if (match) return match;
  }
  return null;
}

/** A campus forward or an explicit forwarded banner. A random sender is not a relay. */
function relayed(text: string, sender: string) {
  const campus = /@(?:[a-z0-9-]+\.)*(?:ac|edu)\.in$/i.test(sender.trim());
  const prefixed = /^(?:fwd|fw)\s*:/i.test((text.split("\n", 1)[0] ?? "").trim());
  return campus || prefixed || /\bforwarded message\b/i.test(text);
}

export function extractExplicitIdentity(text: string, sender = ""): { company: string; role: string; reference?: string } {
  // Provider templates are accepted from the vendor domain, the original From
  // inside a forward, or a campus/forwarded subject that already names the company.
  // A company is never guessed from an unrelated sender.
  const subject = subjectLine(text);
  const origin = nestedSender(text);
  const forwarded = relayed(text, sender);
  const ibm = onDomain(sender, ["ibm.com"]) || onDomain(origin, ["ibm.com"]) || (forwarded && /\bIBM\b/i.test(text));
  if (ibm) {
    const receipt = lineMatch(text, /^You have successfully submitted your IBM job application\s*[-–]\s*(\d{4,10})\s*[-–]\s*(.{2,100})$/i);
    const ref = text.match(/\bRef:\s*(\d{4,10})\s*[-–]\s*([^\n]{2,120}?)(?=\s+(?:Dear|Hello|Hi)\b|$|\n)/i);
    const assessment = lineMatch(text, /^Action Required:\s*IBM\s+.*?\s[-–]\s*(\d{4,10})(?:\s*[-–]\s*|\s+)(.{2,90})$/i);
    const item = receipt ?? ref ?? assessment;
    if (item) return { company: "IBM", role: cleanLabel(item[2]), reference: item[1] };
    if (lineMatch(text, /^Your IBM Application\b|^Action Required:\s*IBM\b/i)) return { company: "IBM", role: "" };
  }
  const capgemini = onDomain(sender, ["capgemini.com", "joinsuperset.com"]) || onDomain(origin, ["capgemini.com", "joinsuperset.com"]) || (forwarded && /\bCapgemini\b/i.test(text));
  if (capgemini) {
    const receipt = lineMatch(text, /^Application submitted:\s*Capgemini['’]s\s*(.+?)(?:\s*\|\||$)/i);
    if (receipt) return { company: "Capgemini", role: cleanLabel(receipt[1]) };
    if (lineMatch(text, /^Capgemini\s*\|\|/i)) return { company: "Capgemini", role: "" };
  }

  const generic = genericIdentity(text);
  if (generic.company) return generic;
  const named = NAMED_EMPLOYERS.filter((item) =>
    onDomain(sender, item.domains) ||
    onDomain(origin, item.domains) ||
    (item.fromSubject && forwarded && item.pattern.test(subject))
  );
  const narrowed = named.filter((item) => {
    if (item.company !== "Capgemini") return true;
    return /\bCapgemini\b/i.test(text) || onDomain(sender, ["capgemini.com"]) || onDomain(origin, ["capgemini.com"]);
  });
  const employers = narrowed.filter((item) => !["HackerRank", "HackerEarth", "SHL", "Superset"].includes(item.company));
  const chosen = employers.length === 1 ? employers : narrowed;
  if (chosen.length === 1) return { company: chosen[0].company, role: generic.role };
  return generic;
}

function genericIdentity(text: string) {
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

export function planRecruitingUpdate(text: string, applications: TrackedApplication[],sender=""): IngestPlan {
  const classified = classifyRecruiting(text, sender);
  if (classified?.category === "job_alert") {
    const listings = extractAlertListings(text, sender);
    const companies = [...new Set(listings.map((item) => item.company).filter(Boolean))];
    const titles = [...new Set(listings.map((item) => item.title).filter(Boolean))];
    return {
      disposition: "review",
      applicationId: null,
      nextStatus: null,
      stage: "general_update",
      category: "job_alert",
      confidence: classified.confidence,
      action: classified.action,
      company: companies.length === 1 ? companies[0] : "",
      role: companies.length === 1 && titles.length === 1 ? titles[0] : "",
      listings,
    };
  }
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
  const identity = extractExplicitIdentity(text, sender);
  const company = identity.company || "Unknown company";
  let match: { id: string } | null = identity.company && classified.confidence >= 80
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
  // An empty role still links when this company has exactly one application.
  // Two applications at that company stay unmatched. uniqueCompanyRoleMatch
  // already returns null in that case.
  if (!match && identity.reference && identity.company && classified.confidence >= 80) {
    const referenced = applications.filter((row) =>
      companiesMatch(row.company, identity.company) && row.notes.includes("Recruiting reference: " + identity.reference)
    );
    if (referenced.length === 1) match = referenced[0];
  }
  if (identity.reference && match) {
    const current=applications.find(row=>row.id===match?.id);
    const known=current?.notes.match(/\bRecruiting reference: (\d+)\b/)?.[1];
    // Do not apply status/rejection for a different IBM requisition with the
    // same job title; a new, uniquely matched saved application may be linked
    // by its explicit confirmation receipt.
    if(known?known!==identity.reference:!(classified.stage==="applied"&&["saved","started"].includes(current?.status??"")))match=null;
  }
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
      ...(identity.reference?{reference:identity.reference}:{}),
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
    ...(identity.reference?{reference:identity.reference}:{}),
  };
}

function cleanLabel(value: string) {
  const cleaned = value.replace(/\s+/g, " ").replace(/[.,;:\s]+$/g, "").trim().slice(0, 80);
  if (/^(the|your|our|this|a|an)$/i.test(cleaned)) {
    return "";
  }
  return cleaned;
}

// Display-only recovery for historical imports. Never change matching or application status.
export function companyName(value?: string|null) {
  const name = value?.replace(/\s+/g, " ").trim() ?? "";
  return /^(?:unknown(?: company)?|n\/a|not specified|company not confirmed)$/i.test(name) ? "" : name;
}

export function receiptLabel(row: {
  detected_company?: string|null; sender?: string|null; subject: string; raw_snippet?: string|null;
}) {
  const saved = companyName(row.detected_company);
  if (saved && saved !== "Unknown company") return saved;
  const text = row.subject + "\n" + (row.raw_snippet ?? "");
  const sender = row.sender ?? "";
  const identity = extractExplicitIdentity(text, sender);
  if (companyName(identity.company)) return identity.company;
  // Some job boards put the employer after the job title or in a receipt line.
  const explicit = text.match(/\b(?:your application (?:was |has been )?(?:submitted|sent|forwarded) to|thank you for (?:your interest in|applying to)|your application for [^\n]{2,90}? at)\s+([^\n!?|]{2,70}?)(?=\s+(?:for|as|has been|was received)\b|[.!|]|\n|$)/i)?.[1]?.trim();
  if (explicit && companyName(explicit) && /^[A-Z0-9][\w&'’.-]*(?: [A-Z0-9][\w&'’.-]*){0,4}$/.test(explicit)) return explicit;
  const label = row.subject.match(/^(?:thank you for applying (?:at|to)|your application (?:to|at)|application (?:submitted to|received by))\s+(.+?)(?:\s+(?:for|as)\s+|\s+[-–|]\s+|[!.]?$)/i)?.[1]?.trim();
  if (label && companyName(label) && /^[A-Z0-9][\w&'’.-]*(?: [A-Z0-9][\w&'’.-]*){0,4}$/.test(label)) return label;
  return "";
}

export function senderDomain(sender?: string|null) {
  return sender?.match(/@([a-z0-9.-]+\.[a-z]{2,})>?$/i)?.[1]?.toLowerCase() ?? "";
}

// Backfill only existing applications. Historical mail is not a new status event.
export function historicalMatch(event: {
  detected_company: string | null; detected_role: string | null;
  confidence_score: number | null; agent_trace_json: unknown;
}, apps: TrackedApplication[]) {
  const trace = event.agent_trace_json as Record<string, unknown> | null;
  if (!trace || !["apps_script", "gmail_oauth"].includes(String(trace.source))
      || !["application_confirmation", "interview", "assessment", "shortlist", "document_request", "follow_up"].includes(String(trace.category))
      || !(Number(event.confidence_score) >= 90) || trace.cancelled) return null;
  const normalize = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const company = normalize(event.detected_company);
  const role = normalize(event.detected_role);
  if (!company || ["unknown company", "unknown", "other"].includes(company)) return null;
  const ref = String(trace.requisition ?? "").trim();
  if (!ref && (!role || ["unknown", "unknown role", "not specified"].includes(role))) return null;
  const candidates = apps.filter(app => {
    if (normalize(app.company) !== company) return false;
    if (role && normalize(app.title) !== role) return false;
    const refs = [...app.notes.matchAll(/^Recruiting reference:\s*([^\s]+)\s*$/gm)];
    return ref ? refs.length === 1 && refs[0][1] === ref : refs.length === 0;
  });
  if (candidates.length !== 1 || ["saved", "started", "rejected", "withdrawn"].includes(candidates[0].status)) return null;
  return candidates[0].id;
}
