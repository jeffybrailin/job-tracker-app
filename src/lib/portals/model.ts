export const PORTALS = [
  { id: "youth4work", label: "Youth4work", endpoint: "https://mcp.youth4work.com/public/mcp", maxPage: 50 },
  { id: "jobsforce", label: "JobsForce India", endpoint: "https://jobsforceindia.com/mcp", maxPage: 10 },
] as const;
export type Portal = typeof PORTALS[number]["id"];
export type PortalQuery = { provider: Portal; q: string; city: string; type: "" | "full-time" | "part-time" | "internship"; entry: boolean; page: number };
export type PortalJob = { id: string; title: string; company: string; place: string; kind: string; experience: string; salary: string; posted: string; deadline: string; url: string; agency: boolean };
export type PortalResult = { provider: Portal; jobs: PortalJob[]; page: number; more: boolean; total: number | null; checkedAt: string };
type Json = Record<string, unknown>;
function object(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}
export function field(value: unknown, max = 100) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max) : "";
}
export function portalQuery(value: unknown): PortalQuery | null {
  const input = object(value);
  const source = PORTALS.find(row => row.id === input.provider);
  if (!source) return null;
  const page = input.page ?? 1;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 || page > source.maxPage) return null;
  if (input.q !== undefined && typeof input.q !== "string" || input.city !== undefined && typeof input.city !== "string") return null;
  if (typeof input.q === "string" && input.q.length > 100 || typeof input.city === "string" && input.city.length > 80) return null;
  const type = input.type ?? "";
  if (type !== "" && type !== "full-time" && type !== "part-time" && type !== "internship") return null;
  return { provider: source.id, q: field(input.q), city: field(input.city,80), type, entry: input.entry === true, page };
}
export function portalArgs(input: PortalQuery): Json {
  const city = /^(india|all)$/i.test(input.city) ? "" : input.provider === "youth4work" && /^bengaluru$/i.test(input.city) ? "Bangalore" : input.city;
  const common = { ...(input.q ? {query:input.q} : {}), ...(city ? {city} : {}), page: input.page };
  return input.provider === "youth4work"
    ? {...common, ...(input.type ? {type:input.type} : {}), ...(input.entry ? {experience:0} : {})}
    : {...common, ...(input.type ? {job_type:input.type} : {}), ...(input.entry ? {fresher:true} : {}), per_page:20};
}
function date(value: unknown) {
  const s = field(value,20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const n = Date.parse(s+"T00:00:00Z");
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === s ? s : "";
}
function sourceLink(value: unknown, provider: Portal): string {
  if (typeof value !== "string" || value.length > 1800) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return "";
    const permitted = provider === "youth4work"
      ? ["cos.youth4work.com", "www.cos.youth4work.com"].includes(url.hostname) && /^\/[^/]+\/jobs\/\d+[-/]/i.test(url.pathname)
      : ["jobsforceindia.com","www.jobsforceindia.com"].includes(url.hostname) && /^\/jobs\/[a-z0-9-]+\/?$/i.test(url.pathname);
    return permitted ? url.href : "";
  } catch {return "";}
}
// Source-reported results are displayed separately from verified employer jobs.
export function normalizePortal(input: PortalQuery, value: unknown, now = new Date()): PortalResult {
  const data = object(value);
  if (!Array.isArray(data.results) || data.page !== input.page || data.results.length > 20) throw new Error("Unexpected portal response");
  const jobs: PortalJob[] = [];
  const seen = new Set<string>();
  for (const item of data.results) {
    const row = object(item);
    const id = typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id > 0 ? String(row.id) : field(row.id,150);
    const title = field(row.title,180);
    const url = sourceLink(row.url,input.provider);
    if (!id || !/^[a-z0-9_-]+$/i.test(id) || !title || !url || seen.has(id)) continue;
    const y = input.provider === "youth4work";
    const hiring = object(row.hiring);
    const agency = !y && hiring.type === "agency";
    const company = y ? field(row.company,150) : agency ? "JobsForce India · confidential client" : field(hiring.name,150);
    if (!company) continue;
    const loc = object(row.location);
    const place = y ? field(row.city,100) : [field(loc.city,80),field(loc.state,80)].filter(Boolean).join(", ");
    const deadline = y ? "" : date(row.valid_through);
    if (deadline && deadline < now.toISOString().slice(0,10)) continue;
    const salary = y ? field(row.salaryLakhsPerYear,50) : field(object(row.salary).label,100);
    const experience = y ? field(row.experienceYears,80) : field(object(row.experience).label,80);
    if (input.entry) {
      // Youth4work's experience filter explicitly includes postings with no
      // experience stated. Do not present those (or senior roles) as fresher
      // openings just because the upstream search returned them.
      const senior = /\b(?:senior|sr\.?|lead|principal|director|head|manager)\b/i.test(title);
      const statedEntry = y
        ? /^(?:0(?:\.0+)?(?:\s*(?:-|–|—|to)\s*\d+(?:\.\d+)?)?(?:\s*(?:yrs?|years?))?|fresher(?:s)?|no experience)$/i.test(experience)
        : row.fresher_friendly === true || object(row.experience).fresher_friendly === true || object(row.experience).min_years === 0;
      if (senior || !statedEntry) continue;
    }
    seen.add(id);
    jobs.push({id,title,company,place:place||"Location not stated",kind:field(y?row.type:row.job_type,50),experience,salary:y&&salary ? "₹"+salary+" LPA" : salary,posted:date(y?row.posted:row.posted_date),deadline,url,agency});
  }
  const limit = PORTALS.find(row=>row.id===input.provider)!.maxPage;
  return {provider:input.provider,jobs,page:input.page,more:input.page<limit && (input.provider==="youth4work"?data.hasMore===true:data.has_more===true),total:input.provider==="jobsforce" && Number.isSafeInteger(data.total) && (data.total as number)>=0 ? data.total as number : null,checkedAt:now.toISOString()};
}
