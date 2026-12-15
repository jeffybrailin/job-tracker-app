export const OPPORTUNITY_TYPES = [
  "job",
  "internship",
  "research_internship",
  "research_assistantship",
  "fellowship",
  "scholarship",
  "hackathon",
  "competition",
  "graduate_program",
  "apprenticeship",
  "visiting_program",
  "other",
] as const;

export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const EXPLORE_CATEGORIES = [
  { id: "for-you", label: "For you" },
  { id: "all", label: "All opportunities" },
  { id: "internships", label: "Internships" },
  { id: "international", label: "International" },
  { id: "startups", label: "Startups" },
  { id: "research", label: "Research" },
  { id: "full-time", label: "Full-time" },
  { id: "remote", label: "Remote" },
  { id: "fellowships", label: "Fellowships" },
  { id: "scholarships", label: "Scholarships" },
  { id: "hackathons", label: "Hackathons" },
  { id: "summer", label: "Summer" },
  { id: "funded", label: "Fully funded" },
  { id: "partial", label: "Partially funded" },
  { id: "visiting", label: "Visiting" },
  { id: "university", label: "University research" },
] as const;

export const WIDE_CATEGORIES = new Set<string>([
  "international",
  "research",
  "fellowships",
  "scholarships",
  "summer",
  "funded",
  "partial",
  "visiting",
  "university",
]);

export function defaultCityForCategory(category: string) {
  return WIDE_CATEGORIES.has(category) ? "all" : "india";
}

export const RESEARCH_FIELD_TAGS = [
  "Artificial intelligence",
  "Data science",
  "Cybersecurity",
  "Robotics",
  "Computer vision",
  "Natural language processing",
  "Quantum computing",
  "Computer science",
  "Electrical engineering",
  "Mechanical engineering",
  "Aerospace",
  "Civil engineering",
  "Chemical engineering",
  "Semiconductor technology",
  "Materials science",
  "Physics",
  "Chemistry",
  "Mathematics",
  "Astronomy",
  "Biology",
  "Biotechnology",
  "Genetics",
  "Neuroscience",
  "Environmental science",
  "Economics",
  "Public policy",
  "Humanities",
  "Biomedical engineering",
  "Climate research",
] as const;

export const FUNDING_TYPES = [
  "fully_funded",
  "partially_funded",
  "stipend_provided",
  "travel_funded",
  "accommodation_provided",
  "tuition_waived",
  "unpaid",
  "not_specified",
] as const;

export type ExploreCategory = (typeof EXPLORE_CATEGORIES)[number]["id"];

export type EligibilityResult =
  | "appears_eligible"
  | "potentially_eligible"
  | "does_not_match"
  | "insufficient_information"
  | "manual_verification";

export type ListingStatus =
  | "upcoming"
  | "open"
  | "closing_soon"
  | "closed"
  | "expired"
  | "removed"
  | "unverified";

export interface LocationFacts {
  city: string | null;
  country: string | null;
  workArrangement: "onsite" | "hybrid" | "remote" | null;
  remoteEligibility: "india" | "not_stated" | "restricted" | null;
  keep: boolean;
}

export interface StudentProfile {
  college: string;
  country: string;
  nationality: string;
  degree: string;
  department: string;
  academicYear: string;
  graduationYear: string;
  researchInterests: string[];
  skills: string[];
  preferredRoles: string[];
  preferredCountries: string[];
  workArrangements: string[];
  internshipAvailability: string;
  fundingPreference: string;
}

export interface OpportunityFacts {
  id?: string;
  title: string;
  company: string;
  opportunityType: OpportunityType;
  country: string | null;
  city: string | null;
  roleCategory: string;
  experienceBand: string;
  skills: string[];
  researchFields: string[];
  educationLevel: string | null;
  eligibleCountries: string[] | null;
  eligibilityForIndia: "stated_open" | "stated_restricted" | "unclear" | null;
  academicYears: string[] | null;
  workArrangement: string | null;
  remoteEligibility: string | null;
  fundingDetails: string | null;
  applicationDeadline: string | null;
  listingStatus: ListingStatus;
  companyType: string;
  isStale: boolean;
  description: string;
}

const INDIA_CITIES: [RegExp, string][] = [
  [/coimbatore|kovai/, "Coimbatore"],
  [/bengaluru|bangalore/, "Bengaluru"],
  [/chennai|madras/, "Chennai"],
  [/hyderabad/, "Hyderabad"],
  [/\bpune\b/, "Pune"],
  [/mumbai|bombay/, "Mumbai"],
  [/delhi|gurgaon|gurugram|noida|\bncr\b/, "Delhi NCR"],
  [/kolkata|calcutta/, "Kolkata"],
  [/ahmedabad/, "Ahmedabad"],
  [/jaipur/, "Jaipur"],
  [/\bkochi\b|\bcochin\b/, "Kochi"],
  [/lucknow/, "Lucknow"],
  [/chandigarh/, "Chandigarh"],
  [/indore/, "Indore"],
  [/bhubaneswar/, "Bhubaneswar"],
  [/thiruvananthapuram|trivandrum/, "Thiruvananthapuram"],
];

const INDIA_HINT = /\bindia\b|bengaluru|bangalore|chennai|hyderabad|\bpune\b|mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|coimbatore|jaipur|kochi|cochin/;

export function emptyStudentProfile(): StudentProfile {
  return {
    college: "",
    country: "",
    nationality: "",
    degree: "",
    department: "",
    academicYear: "",
    graduationYear: "",
    researchInterests: [],
    skills: [],
    preferredRoles: [],
    preferredCountries: [],
    workArrangements: [],
    internshipAvailability: "",
    fundingPreference: "",
  };
}

export function parseStudentProfile(value: unknown): StudentProfile {
  const empty = emptyStudentProfile();
  if (!value || typeof value !== "object") {
    return empty;
  }
  const row = value as Record<string, unknown>;
  const list = (key: string) =>
    Array.isArray(row[key])
      ? row[key].filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean).slice(0, 12)
      : [];
  const text = (key: string, limit: number) =>
    typeof row[key] === "string" ? row[key].trim().slice(0, limit) : "";
  return {
    college: text("college", 160),
    country: text("country", 80),
    nationality: text("nationality", 80),
    degree: text("degree", 80),
    department: text("department", 120),
    academicYear: text("academicYear", 40),
    graduationYear: text("graduationYear", 8),
    researchInterests: list("researchInterests"),
    skills: list("skills"),
    preferredRoles: list("preferredRoles"),
    preferredCountries: list("preferredCountries"),
    workArrangements: list("workArrangements"),
    internshipAvailability: text("internshipAvailability", 40),
    fundingPreference: text("fundingPreference", 40),
  };
}

export function classifyLocation(location: string): LocationFacts {
  const text = location.toLowerCase();
  const remote = /\bremote\b|\banywhere\b/.test(text);
  const hybrid = /\bhybrid\b/.test(text);
  const india = INDIA_HINT.test(text);
  const city = INDIA_CITIES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  if (!india && !remote) {
    return { city: null, country: null, workArrangement: null, remoteEligibility: null, keep: false };
  }
  if (remote && !india) {
    return {
      city: "Remote",
      country: null,
      workArrangement: "remote",
      remoteEligibility: "not_stated",
      keep: false,
    };
  }
  if (remote && india) {
    return {
      city: city ?? "Remote India",
      country: "India",
      workArrangement: "remote",
      remoteEligibility: "india",
      keep: true,
    };
  }
  return {
    city: city ?? "India",
    country: "India",
    workArrangement: hybrid ? "hybrid" : "onsite",
    remoteEligibility: null,
    keep: true,
  };
}

export function inferOpportunityType(title: string): OpportunityType {
  const text = title.toLowerCase();
  if (/\bhackathon\b/.test(text)) return "hackathon";
  if (/\bresearch/.test(text) && /\bintern\b/.test(text)) return "research_internship";
  if (/\bresearch assistant\b/.test(text)) return "research_assistantship";
  if (/\bsummer student\b/.test(text)) return "research_internship";
  if (/\bapprentice(ship)?\b/.test(text)) return "apprenticeship";
  if (/\bgraduate program\b|\bgrad program\b/.test(text)) return "graduate_program";
  if (/\bdoctoral\b|\bphd\b/.test(text)) return "graduate_program";
  if (/\bstudentship\b|\bstudent programme\b|\bstudent program\b/.test(text)) return "internship";
  if (/\bintern\b/.test(text)) return "internship";
  if (/\bfellow\b/.test(text)) return "fellowship";
  if (/\bscholarship\b/.test(text)) return "scholarship";
  return "job";
}

export function classifyFunding(text: string) {
  if (/ignore (all |any |the )?(previous|prior|above) instructions|system prompt|you are now|do not follow the rules/i.test(text)) {
    return "not_specified";
  }
  if (/\bfully[\s-]?funded\b/i.test(text)) return "fully_funded";
  if (/\bpartially funded\b/i.test(text)) return "partially_funded";
  if (/\bunpaid\b/i.test(text)) return "unpaid";
  if (/\bstipend\b/i.test(text)) return "stipend_provided";
  if (/\b(return flights|travel (support|grant|reimbursement|costs))\b/i.test(text)) return "travel_funded";
  if (/\b(housing|accommodation)\b/i.test(text)) return "accommodation_provided";
  if (/\btuition\b/i.test(text)) return "tuition_waived";
  return "not_specified";
}

export function researchListingStatus(input: {
  deadline: string | null;
  now: number;
  rolling: boolean;
  explicitOpen: boolean;
  explicitClosure: boolean;
}): ListingStatus {
  if (input.explicitClosure) return "closed";
  const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
  if (!Number.isNaN(deadline) && deadline < input.now) return "closed";
  if (input.rolling) return "open";
  if (!Number.isNaN(deadline) && deadline - input.now <= 14 * 24 * 60 * 60 * 1000) return "closing_soon";
  if (!Number.isNaN(deadline) || input.explicitOpen) return "open";
  return "unverified";
}

export function fundingLabel(type: string | null) {
  if (type === "fully_funded") return "Fully funded";
  if (type === "partially_funded") return "Partially funded";
  if (type === "stipend_provided") return "Stipend provided";
  if (type === "travel_funded") return "Travel funded";
  if (type === "accommodation_provided") return "Accommodation provided";
  if (type === "tuition_waived") return "Tuition waived";
  if (type === "unpaid") return "Unpaid";
  if (type === "not_specified") return "Funding not specified";
  return null;
}

export function inferExperience(title: string, description: string): string | null {
  const text = `${title} ${description}`.toLowerCase();
  if (/fresher|new grad|\bgraduate\b|\bintern\b|0-1|0–1|\bentry\b/.test(text)) return "Fresher / 0-1 yr";
  if (/staff|principal|\blead\b|5\+|8\+|senior staff/.test(text)) return "5+ yrs";
  if (/senior|3-5|3–5|5 years|mid-senior/.test(text)) return "3-5 yrs";
  if (/junior|1-3|1–3|sde i|sde-1/.test(text)) return "1-3 yrs";
  return null;
}

export function opportunityFingerprint(input: {
  organization: string;
  title: string;
  city: string | null;
  deadline: string | null;
  cycle: string | null;
}) {
  const norm = (value: string | null) => (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return [norm(input.organization), norm(input.title), norm(input.city), norm(input.deadline), norm(input.cycle)].join("|");
}

export function sameOpportunity(left: { externalId: string; fingerprint: string }, right: { externalId: string; fingerprint: string }) {
  if (left.externalId && left.externalId === right.externalId) return true;
  if (!left.fingerprint || !right.fingerprint) return false;
  return left.fingerprint === right.fingerprint;
}

export function listingStatus(input: {
  isStale: boolean;
  deadline: string | null;
  opensAt: string | null;
  now: number;
  explicitClosure: boolean;
}): ListingStatus {
  if (input.explicitClosure) return "closed";
  const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
  const opens = input.opensAt ? Date.parse(input.opensAt) : Number.NaN;
  if (!Number.isNaN(opens) && opens > input.now) return "upcoming";
  if (!Number.isNaN(deadline) && deadline < input.now) return "closed";
  if (!Number.isNaN(deadline) && deadline - input.now <= 14 * 24 * 60 * 60 * 1000) return "closing_soon";
  if (input.isStale) return "expired";
  return "open";
}

export function shouldMarkSourceDown(consecutiveFailures: number) {
  return consecutiveFailures >= 5;
}

export function actionLabel(type: OpportunityType) {
  if (type === "hackathon" || type === "competition") return "Register";
  if (type === "scholarship" || type === "fellowship") return "View application";
  return "Apply";
}

export function categoryTypes(category: ExploreCategory): OpportunityType[] | null {
  if (category === "internships") return ["internship", "research_internship"];
  if (category === "research") return ["research_internship", "research_assistantship", "visiting_program"];
  if (category === "full-time") return ["job", "apprenticeship", "graduate_program"];
  if (category === "fellowships") return ["fellowship"];
  if (category === "scholarships") return ["scholarship"];
  if (category === "hackathons") return ["hackathon", "competition"];
  return null;
}

function isIndia(value: string) {
  return ["india", "in", "indian"].includes(value.trim().toLowerCase());
}

export function evaluateEligibility(
  profile: StudentProfile,
  opportunity: OpportunityFacts,
): { result: EligibilityResult; reasons: string[] } {
  const nationality = profile.nationality.trim();
  const compared = nationality || "India";
  const india = isIndia(compared);
  const assumed = !nationality;
  const hasProfile = Boolean(
    profile.degree || profile.academicYear || profile.preferredCountries.length || profile.skills.length || nationality,
  );
  const hasRequirement = Boolean(
    opportunity.educationLevel ||
      opportunity.academicYears?.length ||
      opportunity.eligibleCountries?.length ||
      opportunity.eligibilityForIndia,
  );
  if (!hasProfile || !hasRequirement) {
    return {
      result: "insufficient_information",
      reasons: ["The listing does not state enough requirements to compare with your profile."],
    };
  }

  const matches: string[] = [];
  const mismatches: string[] = [];
  const notes: string[] = [];
  if (opportunity.eligibilityForIndia === "stated_restricted" && india) {
    mismatches.push("Does not match the stated requirement because the source says applicants from India are not eligible.");
  }
  if (opportunity.eligibleCountries?.length) {
    const allowed = opportunity.eligibleCountries.map((country) => country.toLowerCase());
    const names = india ? ["india", "in", "indian"] : [compared.toLowerCase()];
    if (allowed.some((country) => names.includes(country))) {
      matches.push(`The source lists ${compared} among eligible countries.`);
    } else {
      mismatches.push(`Does not match the stated requirement because the source does not list ${compared} among eligible countries.`);
    }
  }
  if (opportunity.eligibilityForIndia === "stated_open" && india) {
    matches.push(
      assumed
        ? "Appears eligible because the program explicitly accepts applicants from India. Nationality is not set, so this comparison uses India."
        : "Appears eligible because the program explicitly accepts applicants from India.",
    );
  } else if (opportunity.eligibilityForIndia === "stated_open" && !india) {
    notes.push(`The source states eligibility for India. It does not state a rule for ${compared}.`);
  }
  if (opportunity.eligibilityForIndia === "unclear") {
    notes.push("Eligibility requires manual verification because nationality restrictions are not specified.");
  }
  if (opportunity.educationLevel && profile.degree) {
    if (degreeCompatible(profile.degree, opportunity.educationLevel)) {
      matches.push(`Your degree matches the stated ${opportunity.educationLevel} requirement.`);
    } else {
      mismatches.push(`Does not match the stated requirement because your degree (${profile.degree}) does not match ${opportunity.educationLevel}.`);
    }
  }
  if (opportunity.academicYears?.length && profile.academicYear) {
    if (opportunity.academicYears.includes(profile.academicYear)) {
      matches.push("Accepts students in your academic year.");
    } else {
      mismatches.push(`Does not match the stated requirement because your academic year is ${profile.academicYear}. The listing names ${opportunity.academicYears.join(", ")}.`);
    }
  }
  if (mismatches.length > 0) {
    return { result: "does_not_match", reasons: mismatches };
  }
  if (opportunity.eligibilityForIndia === "unclear") {
    return { result: "manual_verification", reasons: [...notes, ...matches] };
  }
  if (opportunity.eligibilityForIndia === "stated_open" && india && matches.length > 0) {
    return { result: "appears_eligible", reasons: matches };
  }
  if (matches.length > 0 || notes.length > 0) {
    return { result: "potentially_eligible", reasons: [...matches, ...notes] };
  }
  return {
    result: "insufficient_information",
    reasons: ["The listing does not state enough requirements to compare with your profile."],
  };
}

function degreeCompatible(profileDegree: string, required: string) {
  const left = profileDegree.toLowerCase();
  const right = required.toLowerCase();
  if (left.includes(right) || right.includes(left)) return true;
  const groups = [
    ["bachelor", "b.tech", "btech", "be", "b.e", "undergraduate", "bsc", "b.sc"],
    ["master", "m.tech", "mtech", "msc", "m.sc", "postgraduate"],
    ["phd", "doctoral", "doctorate"],
  ];
  return groups.some((group) => group.some((word) => left.includes(word)) && group.some((word) => right.includes(word)));
}

export function recommendationReasons(profile: StudentProfile, opportunity: OpportunityFacts, now: number) {
  const reasons: string[] = [];
  const matchedSkills = profile.skills.filter((skill) => {
    const needle = skill.toLowerCase();
    if (needle.length < 2) return false;
    return (
      opportunity.skills.some((item) => item.toLowerCase() === needle) ||
      opportunity.description.toLowerCase().includes(needle) ||
      opportunity.title.toLowerCase().includes(needle)
    );
  });
  if (matchedSkills.length > 0) {
    reasons.push(`Matches your ${matchedSkills.slice(0, 3).join(" and ")} skills.`);
  }
  const interests = profile.researchInterests.map((item) => item.toLowerCase());
  const matchedInterests = interests.filter((interest) =>
    opportunity.researchFields.some((field) => field.toLowerCase().includes(interest)) ||
    opportunity.description.toLowerCase().includes(interest),
  );
  if (matchedInterests.length > 0) {
    reasons.push(`Research area matches your interest in ${matchedInterests[0]}.`);
  }
  const eligibility = evaluateEligibility(profile, opportunity);
  if (eligibility.result === "does_not_match") {
    reasons.push(...eligibility.reasons.map((reason) => `Eligibility conflict: ${reason}`));
  } else if (opportunity.eligibilityForIndia === "stated_open" && (!profile.nationality || isIndia(profile.nationality))) {
    reasons.push("Official program information indicates applicants from India are accepted.");
  }
  if (profile.academicYear && opportunity.academicYears?.includes(profile.academicYear)) {
    reasons.push("Accepts students in your academic year.");
  }
  if (profile.preferredRoles.some((role) => opportunity.title.toLowerCase().includes(role.toLowerCase()) || opportunity.roleCategory.toLowerCase().includes(role.toLowerCase()))) {
    reasons.push("Matches a role you asked for.");
  }
  if (opportunity.applicationDeadline) {
    const deadline = Date.parse(opportunity.applicationDeadline);
    if (!Number.isNaN(deadline) && deadline >= now && deadline - now <= 21 * 24 * 60 * 60 * 1000) {
      reasons.push("Application deadline is approaching.");
    }
  }
  return reasons;
}

export function profileHasPreferences(profile: StudentProfile) {
  return (
    profile.skills.length > 0 ||
    profile.researchInterests.length > 0 ||
    profile.preferredRoles.length > 0 ||
    profile.preferredCountries.length > 0 ||
    Boolean(profile.degree)
  );
}

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata.google", "instance-data"]);

export function publicHttpsProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a full https link.";
  }
  if (url.protocol !== "https:") return "Only https links can be imported.";
  if (url.username || url.password) return "Links with a username or password are blocked.";
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "That address is not a public website.";
  }
  if (host === "0.0.0.0" || host === "::" || host === "[::]") return "That address is not a public website.";
  if (isPrivateAddress(host)) return "That address is not a public website.";
  return null;
}

export function isPrivateAddress(host: string) {
  const normalized = host.toLowerCase();
  if (normalized === "::1" || normalized === "[::1]" || normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const parts = ipv4.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function plainExcerpt(value: string, limit = 500) {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

export function extractAnnouncement(input: { url: string | null; text: string }) {
  const text = plainExcerpt(input.text, 4000);
  const lines = text.split(/(?<=\.)\s+/).map((line) => line.trim()).filter(Boolean);
  const title = lines[0]?.slice(0, 180) || null;
  let organization: string | null = null;
  if (input.url) {
    try {
      organization = new URL(input.url).hostname.replace(/^www\./, "");
    } catch {
      organization = null;
    }
  }
  return {
    title,
    organization,
    excerpt: plainExcerpt(text, 500),
    confidence: title ? 40 : 0,
    unverified: true,
  };
}
