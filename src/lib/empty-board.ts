export type EmptyFilters = {
  q: string;
  city: string;
  experience: string;
  freshness: string;
  category: string;
  country: string;
  provider: string;
  availability: string;
  stipend: string;
  starts: string;
  verified: string;
  arrangement: string;
  direct: string;
  company: string;
  itFamily: string;
  itLevel: string;
  eligibility: string;
  outside: string;
  paid: string;
};

export type EmptyAlternative = {
  label: string;
  patch: Partial<EmptyFilters>;
};

const FRESHNESS: Record<string, string> = {
  today: "Published today (IST)",
  discovered: "Newly discovered today (IST)",
  discovered24: "First stored in the last 24 hours",
  discovered3d: "First stored in the last 3 days",
  discovered7d: "First stored in the last 7 days",
  updates: "Published or first stored in the last 24 hours",
  "24h": "Published in the last 24 hours",
  "3d": "Published in the last 3 days",
  "7d": "Published in the last 7 days",
  "14d": "Published in the last 14 days",
  "30d": "Published in the last 30 days",
  older: "Inactive or stale only",
  any: "All ages and states",
};

/** Names the filters that are actually applied. Does not change them. */
export function explainEmptyResult(filters: EmptyFilters): { reasons: string[]; alternatives: EmptyAlternative[] } {
  const reasons: string[] = [];
  if (filters.category === "it") reasons.push("Category is IT jobs.");
  else if (filters.category && filters.category !== "all") reasons.push(`Category is ${filters.category.replaceAll("-", " ")}.`);
  if (!filters.city || filters.city === "india") reasons.push("Location is India.");
  else if (filters.city !== "all") reasons.push(`Location is ${filters.city}.`);
  if (filters.country) reasons.push(`Country contains “${filters.country}”.`);
  if (filters.outside === "India") reasons.push("Country is outside India.");
  const freshness = FRESHNESS[filters.freshness];
  if (freshness) reasons.push(`Freshness is ${freshness}.`);
  if (filters.freshness === "today") {
    reasons.push("Published today uses the employer publication date from midnight IST. A role first stored today is not included unless that date is today. Roles with no publication date stay out.");
  }
  if (filters.freshness === "discovered") {
    reasons.push("Newly discovered today uses the first time Grow Track stored the role, from midnight IST. It does not change the employer publication date.");
  }
  if (filters.experience) reasons.push(`Experience is ${filters.experience}.`);
  if (filters.itLevel === "entry") reasons.push("Career level is entry-level or graduate.");
  if (filters.itLevel === "internship") reasons.push("Career level is internships or apprenticeships.");
  if (filters.itFamily) reasons.push("An IT specialization is selected.");
  if (filters.provider) reasons.push(`Source is ${filters.provider}.`);
  if (filters.company) reasons.push(`Company contains “${filters.company}”.`);
  if (filters.direct === "employer") reasons.push("Apply path is a direct employer board or ATS.");
  if (filters.availability === "confirmed") reasons.push("Availability is confirmed open within 7 days.");
  else if (filters.availability) reasons.push(`Availability is ${filters.availability.replaceAll("_", " ")}.`);
  if (filters.verified === "7d") reasons.push("Verification is limited to the last 7 days.");
  if (filters.stipend === "stated" || filters.paid === "yes") reasons.push("Pay or funding must be stated on the listing.");
  if (filters.starts) reasons.push(`Program start year is ${filters.starts}. This matches a year the source stated. It is not a graduating-batch guess.`);
  if (filters.arrangement) reasons.push(`Work arrangement is ${filters.arrangement}.`);
  if (filters.eligibility) reasons.push("An India-eligibility value is selected.");
  if (filters.q) reasons.push(`Search text is “${filters.q}”.`);

  const alternatives: EmptyAlternative[] = [];
  if (filters.freshness === "today") {
    alternatives.push({ label: "Look at newly discovered today", patch: { freshness: "discovered" } });
    alternatives.push({ label: "Look at publication dates from the last 7 days", patch: { freshness: "7d" } });
  } else if (filters.freshness.startsWith("discovered")) {
    alternatives.push({ label: "Look at employer publication dates from the last 7 days", patch: { freshness: "7d" } });
  }
  if (!filters.city || filters.city === "india") {
    alternatives.push({ label: "Look at all stored locations", patch: { city: "all" } });
  }
  if (filters.category === "it") {
    alternatives.push({ label: "Look at every category", patch: { category: "all", itFamily: "", itLevel: "" } });
  }
  return { reasons, alternatives: alternatives.slice(0, 4) };
}
