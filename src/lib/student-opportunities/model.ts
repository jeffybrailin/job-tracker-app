export type StudentOpportunity = {
  title: string; organizer: string; kind: string; source: string; url: string;
  deadline: string | null; location: string; fee: string; eligibility: string; deadlineType: string; checkedAt: string;
};
export const SOURCES = ["Unstop", "Devpost", "KnowAFest", "Devfolio", "MLH", "LinkedIn", "Naukri", "Other organizer"] as const;
export const KINDS = ["Job", "Internship", "Hackathon", "Competition"] as const;
const MAX_AGE = 72 * 60 * 60 * 1000;
const timestamp = (value: string | null) => value === null ? NaN : /T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
export function validOpportunity(item: StudentOpportunity) {
  if (!item || typeof item !== "object") return false;
  const required = ["title","organizer","kind","source","url","location","fee","eligibility","deadlineType","checkedAt"] as const;
  if (!required.every(key => typeof item[key] === "string" && item[key].trim() && item[key].length <= 500)) return false;
  if (!KINDS.some(kind => kind === item.kind) || !SOURCES.some(source => source === item.source)) return false;
  if (item.deadline === null ? !["Job","Internship"].includes(item.kind) : typeof item.deadline !== "string" || !Number.isFinite(timestamp(item.deadline))) return false;
  if (!Number.isFinite(timestamp(item.checkedAt))) return false;
  try {
    const url = new URL(item.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname;
    const domains: Record<string,string> = {Unstop:"unstop.com",Devpost:"devpost.com",KnowAFest:"knowafest.com",Devfolio:"devfolio.co",MLH:"mlh.com",LinkedIn:"linkedin.com",Naukri:"naukri.com"};
    const expected = domains[item.source];
    if (expected && host !== expected && !host.endsWith("." + expected)) return false;
    if (item.source === "LinkedIn") return /^\/jobs\/view\/[^/]+\/?$/.test(url.pathname);
    if (item.source === "Naukri") return /^\/job-listings-[^/]+\/?$/.test(url.pathname);
    return true;
  } catch { return false; }
}
export function visibleOpportunities(items: StudentOpportunity[], now: number, filters: {q?:string; kind?:string; source?:string; free?:boolean} = {}) {
  const seen = new Set<string>();
  return items.filter(item => {
    if (!validOpportunity(item)) return false;
    const checked = timestamp(item.checkedAt);
    if ((item.deadline !== null && timestamp(item.deadline) <= now) || checked > now || now - checked > MAX_AGE) return false;
    const key = new URL(item.url).hostname + new URL(item.url).pathname.replace(/\/$/, "");
    const nameKey = item.kind + ":" + item.title.toLowerCase().trim() + ":" + item.organizer.toLowerCase().trim();
    if (seen.has(key) || seen.has(nameKey)) return false;
    seen.add(key); seen.add(nameKey);
    if (filters.kind && item.kind !== filters.kind || filters.source && item.source !== filters.source) return false;
    if (filters.free && !["Free", "Free registration", "No application fee"].includes(item.fee)) return false;
    return !filters.q || [item.title,item.organizer,item.location,item.eligibility].join(" ").toLowerCase().includes(filters.q.toLowerCase().trim());
  }).sort((a,b) => (a.deadline === null ? Infinity : timestamp(a.deadline)) - (b.deadline === null ? Infinity : timestamp(b.deadline)));
}
