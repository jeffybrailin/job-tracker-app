export const AVAILABILITY_STATES = [
  "open",
  "closing_soon",
  "closed",
  "expired",
  "upcoming",
  "paused",
  "unknown",
  "requires_manual",
] as const;

export const LINK_HEALTH_STATES = [
  "working",
  "redirected",
  "broken",
  "access_restricted",
  "timed_out",
  "suspicious_redirect",
  "requires_verification",
] as const;

export type AvailabilityState = (typeof AVAILABILITY_STATES)[number];
export type LinkHealthState = (typeof LINK_HEALTH_STATES)[number];
export type HealthConfidence = "high" | "medium" | "low";

export type HealthInput = {
  httpStatus: number | null;
  timedOut: boolean;
  networkError: boolean;
  captcha: boolean;
  redirect: "none" | "same_site" | "suspicious";
  bodyText: string | null;
  providerActive: boolean | null;
  deadline: string | null;
  now: number;
  previousAvailability: string | null;
};

export type HealthResult = {
  availability: AvailabilityState;
  linkHealth: LinkHealthState;
  confidence: HealthConfidence;
  evidence: string;
  failure: string | null;
  hideFromActiveFeed: boolean;
};

const CLOSED_PHRASE = /no longer available|no longer open|no longer accepting|position has been filled|this job has expired|this position is closed|applications are closed|application is closed|job is closed|posting has expired|vacancy has been filled|this job is no longer|the position has been closed/i;
const OPEN_PHRASE = /applications are open|applications currently open|still accepting applications|apply for this job|submit application|apply now/i;
const PAUSED_PHRASE = /applications are paused|posting is on hold|position is on hold/i;
const CAPTCHA_PHRASE = /captcha|verify you are human|cf-challenge|incapsula incident|attention required/i;
const DAY = 24 * 60 * 60 * 1000;

export function pageLooksClosed(text: string) {
  return CLOSED_PHRASE.test(text);
}

export function pageLooksOpen(text: string) {
  return OPEN_PHRASE.test(text);
}

export function pageAsksForCaptcha(text: string) {
  return CAPTCHA_PHRASE.test(text);
}

function keep(previous: string | null): AvailabilityState {
  if (previous === "open" || previous === "closing_soon" || previous === "upcoming" || previous === "paused") {
    return previous;
  }
  return "unknown";
}

function linkFromRedirect(redirect: HealthInput["redirect"], fallback: LinkHealthState): LinkHealthState {
  if (redirect === "suspicious") return "suspicious_redirect";
  if (redirect === "same_site") return "redirected";
  return fallback;
}

function transportLink(input: HealthInput, captcha: boolean): LinkHealthState {
  if (input.redirect === "suspicious") return "suspicious_redirect";
  if (captcha) return "requires_verification";
  if (input.timedOut || input.networkError) return "timed_out";
  if (input.httpStatus === 404) return "broken";
  if (input.httpStatus === 403) return "access_restricted";
  if (input.httpStatus !== null && input.httpStatus >= 500) return "requires_verification";
  if (input.httpStatus === 200 || input.httpStatus === 304) return linkFromRedirect(input.redirect, "working");
  return "requires_verification";
}

export function classifyOpportunityHealth(input: HealthInput): HealthResult {
  const body = input.bodyText ?? "";
  const captcha = input.captcha || pageAsksForCaptcha(body);
  const usable = (input.httpStatus === 200 || input.httpStatus === 304) && !input.timedOut && !input.networkError && !captcha && input.redirect !== "suspicious";
  if (input.providerActive === true && !usable) {
    const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
    const deadlinePassed = !Number.isNaN(deadline) && deadline < input.now;
    const deadlineSoon = !Number.isNaN(deadline) && deadline >= input.now && deadline - input.now <= 14 * DAY;
    const linkHealth = transportLink(input, captcha);
    if (deadlinePassed) {
      return {
        availability: "requires_manual",
        linkHealth,
        confidence: "low",
        evidence: "The stored deadline has passed, and the provider still lists the posting.",
        failure: "deadline_conflict",
        hideFromActiveFeed: false,
      };
    }
    return {
      availability: deadlineSoon ? "closing_soon" : "open",
      linkHealth,
      confidence: "high",
      evidence: "Checked against the official provider listing, which still includes this posting.",
      failure: null,
      hideFromActiveFeed: false,
    };
  }
  if (input.timedOut || input.networkError) {
    return {
      availability: keep(input.previousAvailability),
      linkHealth: "timed_out",
      confidence: "low",
      evidence: "Website inaccessible — availability not confirmed.",
      failure: input.timedOut ? "timeout" : "network",
      hideFromActiveFeed: false,
    };
  }
  if (captcha) {
    return {
      availability: "requires_manual",
      linkHealth: "requires_verification",
      confidence: "low",
      evidence: "The page asked for a human check. Availability was not confirmed.",
      failure: "captcha",
      hideFromActiveFeed: false,
    };
  }
  if (input.redirect === "suspicious") {
    return {
      availability: "requires_manual",
      linkHealth: "suspicious_redirect",
      confidence: "low",
      evidence: "The application link redirected to a different site. The vacancy was not marked closed from that redirect.",
      failure: "suspicious_redirect",
      hideFromActiveFeed: false,
    };
  }
  const status = input.httpStatus;
  if (status === 403) {
    return {
      availability: "requires_manual",
      linkHealth: "access_restricted",
      confidence: "low",
      evidence: "The site refused the check. That is not evidence the vacancy expired.",
      failure: "http_403",
      hideFromActiveFeed: false,
    };
  }
  if (status !== null && status >= 500) {
    return {
      availability: keep(input.previousAvailability),
      linkHealth: "requires_verification",
      confidence: "low",
      evidence: "The site returned an error. Availability was not changed.",
      failure: `http_${status}`,
      hideFromActiveFeed: false,
    };
  }
  if (status === 404) {
    return {
      availability: "requires_manual",
      linkHealth: "broken",
      confidence: "low",
      evidence: "The application link returned HTTP 404. That needs a further check before the vacancy is marked closed.",
      failure: "http_404",
      hideFromActiveFeed: false,
    };
  }
  if (status === null || (status !== 200 && status !== 304)) {
    return {
      availability: "requires_manual",
      linkHealth: "requires_verification",
      confidence: "low",
      evidence: "The check did not produce a usable page. Availability was not confirmed.",
      failure: status === null ? "no_status" : `http_${status}`,
      hideFromActiveFeed: false,
    };
  }

  const link = linkFromRedirect(input.redirect, "working");
  if (input.providerActive === false) {
    return {
      availability: "requires_manual",
      linkHealth: link,
      confidence: "low",
      evidence: "The provider API did not list this posting, and that alone is not treated as a closed vacancy.",
      failure: "provider_missing",
      hideFromActiveFeed: false,
    };
  }

  const closed = pageLooksClosed(body);
  const open = pageLooksOpen(body);
  const paused = PAUSED_PHRASE.test(body);
  if (closed && input.providerActive === true) {
    return {
      availability: "requires_manual",
      linkHealth: link,
      confidence: "low",
      evidence: "The provider still lists the posting, and the page also contains a closed-position phrase.",
      failure: "conflicting_evidence",
      hideFromActiveFeed: false,
    };
  }
  if (paused && !closed) {
    return {
      availability: "paused",
      linkHealth: link,
      confidence: "medium",
      evidence: "The page says the posting is paused or on hold.",
      failure: null,
      hideFromActiveFeed: true,
    };
  }
  if (closed) {
    return {
      availability: "closed",
      linkHealth: link,
      confidence: "high",
      evidence: "Application page returned a closed-position message — marked Closed.",
      failure: null,
      hideFromActiveFeed: true,
    };
  }

  const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
  const deadlinePassed = !Number.isNaN(deadline) && deadline < input.now;
  const deadlineSoon = !Number.isNaN(deadline) && deadline >= input.now && deadline - input.now <= 14 * DAY;
  if (deadlinePassed && open) {
    return {
      availability: "requires_manual",
      linkHealth: link,
      confidence: "low",
      evidence: "The stored deadline has passed, and the page still says applications are open.",
      failure: "deadline_conflict",
      hideFromActiveFeed: false,
    };
  }
  if (deadlinePassed && input.providerActive === true) {
    return {
      availability: "requires_manual",
      linkHealth: link,
      confidence: "low",
      evidence: "The stored deadline has passed, and the provider still lists the posting.",
      failure: "deadline_conflict",
      hideFromActiveFeed: false,
    };
  }
  if (deadlinePassed) {
    return {
      availability: "expired",
      linkHealth: link,
      confidence: "medium",
      evidence: "The verified deadline has passed and the page does not say applications are still open.",
      failure: null,
      hideFromActiveFeed: true,
    };
  }

  if (input.providerActive === true || open) {
    const availability = deadlineSoon ? "closing_soon" : "open";
    return {
      availability,
      linkHealth: link,
      confidence: input.providerActive === true ? "high" : "medium",
      evidence: input.providerActive === true
        ? "Checked against the official provider listing, which still includes this posting."
        : "The application page still contains an apply action. No provider API status was available.",
      failure: null,
      hideFromActiveFeed: false,
    };
  }

  return {
    availability: "requires_manual",
    linkHealth: link,
    confidence: "low",
    evidence: "The page loaded and did not say whether the vacancy is open or closed.",
    failure: "ambiguous_page",
    hideFromActiveFeed: false,
  };
}

export function unchangedHealth(previous: string | null): HealthResult {
  return {
    availability: keep(previous),
    linkHealth: "working",
    confidence: "medium",
    evidence: "The page has not changed since the last check.",
    failure: null,
    hideFromActiveFeed: false,
  };
}

export function healthSummary(input: {
  availability: string | null;
  linkHealth: string | null;
  checkedAt: string | null;
  evidence: string | null;
  deadline: string | null;
  now: number;
  listingStatus?: string | null;
}) {
  if (!input.checkedAt) {
    return null;
  }
  const checked = Date.parse(input.checkedAt);
  const hours = Number.isNaN(checked) ? null : Math.max(1, Math.round((input.now - checked) / 3_600_000));
  const ago = hours === null ? "recently" : hours < 24 ? `${hours}h ago` : `${Math.max(1, Math.round(hours / 24))}d ago`;
  const detail = input.evidence || "No evidence sentence was stored.";
  if (input.linkHealth === "suspicious_redirect") {
    return { label: "Suspicious redirect", detail, tone: "warning" as const };
  }
  if (input.linkHealth === "broken") {
    return { label: "Link unavailable", detail, tone: "warning" as const };
  }
  if (input.linkHealth === "timed_out") {
    return { label: "Temporarily unavailable", detail, tone: "neutral" as const };
  }
  if (input.availability === "unknown") {
    return { label: "Unknown", detail, tone: "neutral" as const };
  }
  if (input.listingStatus === "removed" && input.availability !== "open" && input.availability !== "closing_soon") {
    return { label: "Removed", detail, tone: "expired" as const };
  }
  if (input.availability === "requires_manual") {
    return { label: "Needs review", detail, tone: "warning" as const };
  }
  if (input.availability === "closed") {
    return { label: "Application closed", detail, tone: "expired" as const };
  }
  if (input.availability === "expired") {
    return { label: "Deadline passed", detail, tone: "expired" as const };
  }
  if (input.availability === "paused") {
    return { label: "Paused", detail, tone: "warning" as const };
  }
  if (input.availability === "closing_soon") {
    const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
    if (!Number.isNaN(deadline) && deadline >= input.now) {
      const days = Math.max(1, Math.ceil((deadline - input.now) / DAY));
      return { label: `Closing in ${days} day${days === 1 ? "" : "s"}`, detail, tone: "closing" as const };
    }
    return { label: "Closing soon", detail, tone: "closing" as const };
  }
  if (input.availability === "open") {
    return { label: hours !== null && hours <= 12 ? "Verified open" : `Checked ${ago}`, detail, tone: "verified" as const };
  }
  return { label: `Checked ${ago}`, detail, tone: "neutral" as const };
}

export function sourceProvenance(input: {
  sourceAts: string;
  verificationStatus: string;
  organizationType: string | null;
}) {
  if (input.verificationStatus === "needs_review" || input.sourceAts === "import") {
    return input.sourceAts === "import" ? "Community submitted" : "Requires review";
  }
  if (input.sourceAts === "official_page" && input.organizationType === "university") {
    return "Official university announcement";
  }
  if (input.organizationType === "research_institute" && input.verificationStatus === "verified_source") {
    return "Verified research institute";
  }
  if (input.sourceAts === "official_page" && input.verificationStatus === "verified_source") {
    return "Official employer listing";
  }
  if (["greenhouse", "lever", "ashby", "smartrecruiters", "workable"].includes(input.sourceAts) && input.verificationStatus === "verified_source") {
    return "Authorized job provider";
  }
  return "Requires review";
}

export function publicationSince(kind: string, now: number): string | null {
  if (kind === "today") {
    const istOffset = 330 * 60_000;
    return new Date(Math.floor((now + istOffset) / DAY) * DAY - istOffset).toISOString();
  }
  return freshnessWindow(kind, now).since;
}

/** Discovery windows count first storage. They do not rewrite the employer publication date. */
export function discoveryWindowKind(kind: string): string | null {
  if (kind === "discovered") return "today";
  if (kind === "discovered24") return "24h";
  if (kind === "discovered3d") return "3d";
  if (kind === "discovered7d") return "7d";
  return null;
}

export function freshnessWindow(kind: string, now: number) {
  if (kind === "any") return { since: null as string | null, stale: "include" as const };
  if (kind === "older") return { since: null, stale: "only" as const };
  const days = kind === "24h" || kind === "today" ? 1 : kind === "3d" ? 3 : kind === "7d" ? 7 : kind === "14d" ? 14 : kind === "30d" ? 30 : null;
  if (!days) return { since: null, stale: "hide" as const };
  return { since: new Date(now - days * DAY).toISOString(), stale: "hide" as const };
}

export function explainMatch(input: {
  profileSkills: string[];
  degree: string;
  preferredCountries: string[];
  interests: string[];
  title: string;
  description: string;
  requiredSkills: string[];
  researchFields: string[];
  educationLevel: string | null;
  country: string | null;
}) {
  const notes: string[] = [];
  const required = input.requiredSkills.map(skill => skill.trim()).filter((skill, index, all) => skill.length > 0 && all.findIndex(item => item.toLowerCase() === skill.toLowerCase()) === index);
  const profile = input.profileSkills.map((skill) => skill.trim()).filter(Boolean);
  const haystack = `${input.title} ${input.description} ${input.researchFields.join(" ")}`.toLowerCase();
  const matchedSkills = required.filter((skill) => profile.some((item) => item.toLowerCase() === skill.toLowerCase()));
  const missingSkills = required.filter((skill) => !matchedSkills.some((item) => item.toLowerCase() === skill.toLowerCase()));
  const profileHits = profile.filter((skill) => haystack.includes(skill.toLowerCase()));
  let percent: number | null = null;
  if (required.length > 0 && profile.length === 0) {
    notes.push("Add skills to your profile to calculate a match percentage.");
  } else if (required.length > 0) {
    percent = Math.round((matchedSkills.length / required.length) * 100);
    notes.push(`${matchedSkills.length} of ${required.length} stated required skills appear in your profile.`);
  } else if (profileHits.length > 0) {
    notes.push(`The listing text mentions ${profileHits.slice(0, 3).join(", ")} from your profile. No required-skill list is stored, so there is no match percentage.`);
  } else {
    notes.push("Not enough stated skills to calculate a match.");
  }
  if (input.educationLevel && input.degree) {
    notes.push(`Education on the listing: ${input.educationLevel}. Your profile says ${input.degree}.`);
  }
  if (input.country && input.preferredCountries.length > 0) {
    const wanted = input.preferredCountries.some((country) => country.toLowerCase() === input.country?.toLowerCase());
    notes.push(wanted ? `${input.country} is one of the countries you listed.` : `${input.country} is not one of the countries you listed.`);
  }
  const interest = input.interests.find((item) => input.researchFields.some((field) => field.toLowerCase().includes(item.toLowerCase())));
  if (interest) notes.push(`Research field overlaps your interest in ${interest}.`);
  notes.push("This overlap is not a probability of being hired.");
  return { percent, matchedSkills, missingSkills, profileHits, notes };
}

export function referralDraft(input: { title: string; company: string; skills: string[] }) {
  const skills = input.skills.map((skill) => skill.trim()).filter((skill) => skill.length > 1).slice(0, 3);
  const experience = skills.length > 0 ? ` I have worked with ${skills.join(", ")}.` : "";
  return `Hello, I am preparing an application for ${input.title} at ${input.company}.${experience} If you are the right person to point me to the public application, I would appreciate that. A referral is not expected.`;
}

export const ACTION_LABELS = {
  open: "Open official application website",
  confirm: "Confirm submission",
  save: "Save opportunity",
  unsave: "Remove saved opportunity",
  saved: "Saved in your tracker",
  more: "More actions",
  submitted: "Yes, submitted",
  notYet: "Not yet",
} as const;
