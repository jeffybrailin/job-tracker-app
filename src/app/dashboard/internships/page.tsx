import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { indiaEligibilityText, programmeWindow, type ProgrammeWindow } from "@/lib/career-platform";
import { requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";

const WINDOWS: ProgrammeWindow[] = ["open", "upcoming", "closed", "uncertain"];
const WINDOW_LABEL = { open: "Open", upcoming: "Upcoming", closed: "Closed", uncertain: "Uncertain" };

const PAGE_SIZE = 40;

type InternshipRow = {
  id: string;
  title: string;
  company: string;
  country: string | null;
  duration_text: string | null;
  eligibility_for_india: string | null;
  funding_details: string | null;
  stipend_min: number | null;
  stipend_max: number | null;
  compensation_currency: string | null;
  accommodation_support: string | null;
  travel_support: string | null;
  application_deadline: string | null;
  official_source_url: string | null;
  apply_url: string | null;
  published_at: string | null;
  discovered_at: string | null;
  last_verified_at: string | null;
  health_checked_at: string | null;
  listing_status: string | null;
  availability_state: string | null;
  verification_status: string | null;
  opportunity_type: string | null;
};

type InternshipQuery = {
  ilike(column: string, pattern: string): InternshipQuery;
  eq(column: string, value: string): InternshipQuery;
  in(column: string, values: string[]): InternshipQuery;
  not(column: string, operator: string, value: string): InternshipQuery;
  or(filters: string): InternshipQuery;
  order(column: string, options: { ascending: boolean; nullsFirst: boolean }): InternshipQuery;
  range(from: number, to: number): Promise<{ data: InternshipRow[] | null; error: { message: string } | null }>;
};

export default function InternshipsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading internships…</p>}>
      <Internships searchParams={searchParams} />
    </Suspense>
  );
}

function one(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

async function Internships({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const params = await searchParams;
  const q = one(params.q).replace(/[%_]/g, "").slice(0, 80);
  const windowFilter = one(params.window) === "open" || one(params.window) === "closed" ? one(params.window) : "all";
  const sort = one(params.sort) === "deadline" ? "deadline" : "verified";
  const page = Math.max(1, Math.floor(Number(one(params.page)) || 1));
  const supabase = await createClient();
  // Conditional filters on this select exceed TypeScript's instantiation depth.
  let request = supabase
    .from("jobs")
    .select("id, title, company, country, duration_text, eligibility_for_india, funding_details, stipend_min, stipend_max, compensation_currency, accommodation_support, travel_support, application_deadline, official_source_url, apply_url, published_at, discovered_at, last_verified_at, health_checked_at, listing_status, availability_state, verification_status, opportunity_type")
    .in("opportunity_type", ["internship", "research_internship", "research_assistantship", "visiting_program", "fellowship"])
    .not("country", "is", null)
    .neq("country", "India")
    .neq("source_ats", "mail") as unknown as InternshipQuery;
  if (q) request = request.ilike("title", `%${q}%`);
  if (windowFilter === "open") {
    request = request.eq("verification_status", "verified_source").in("availability_state", ["open", "closing_soon"]).not("listing_status", "in", "(closed,expired,removed)");
  } else if (windowFilter === "closed") {
    request = request.or("listing_status.in.(closed,expired,removed),availability_state.in.(closed,expired,removed)");
  }
  request = sort === "deadline"
    ? request.order("application_deadline", { ascending: true, nullsFirst: false })
    : request.order("last_verified_at", { ascending: false, nullsFirst: false });
  const { data, error } = await request.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) {
    return <p className="mx-auto max-w-3xl px-4 py-10 text-sm" role="alert">The internship list could not be loaded.</p>;
  }
  const rows = (data ?? []).map((row) => ({
    ...row,
    window: programmeWindow({
      availability: row.availability_state,
      listingStatus: row.listing_status,
      verificationStatus: row.verification_status,
    }),
  }));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <PageHeader
        title="International internships"
        description="Stored research and internship listings with a named country other than India. A row stays uncertain until the source is verified open."
      />
      <nav aria-label="Internship filters" className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link href="/dashboard/live-jobs?category=internships&paid=yes&city=all" className="rounded-[9px] bg-surface px-3 py-1.5 text-ink">Paid internships</Link>
        <Link href="/dashboard/live-jobs?category=funded" className="rounded-[9px] bg-surface px-3 py-1.5 text-ink">Fully funded</Link>
        <Link href="/dashboard/live-jobs?category=research&city=all&outside=India" className="rounded-[9px] bg-surface px-3 py-1.5 text-ink">International research</Link>
        <Link href="/dashboard/live-jobs?availability=closing_soon&city=all" className="rounded-[9px] bg-surface px-3 py-1.5 text-ink">Closing soon</Link>
      </nav>
      <form className="mt-4 flex flex-wrap items-end gap-3 text-sm" method="get">
        <label>Search titles
          <input name="q" defaultValue={q} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-3" />
        </label>
        <label>Status
          <select name="window" defaultValue={windowFilter} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-2">
            <option value="all">All stored</option>
            <option value="open">Verified open</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label>Sort
          <select name="sort" defaultValue={sort} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-2">
            <option value="verified">Last verified</option>
            <option value="deadline">Deadline</option>
          </select>
        </label>
        <button className="h-10 rounded-[9px] border border-rule px-3" type="submit">Apply</button>
      </form>
      <p className="mt-4 text-sm text-muted">
        {rows.length === 0
          ? "No stored rows match this page. Listings without a country are omitted. Nothing here promises eligibility or selection."
          : `Showing ${rows.length} stored rows on page ${page}. Upcoming and uncertain rows stay in All stored. Nothing here promises eligibility or selection.`}
      </p>
      {WINDOWS.map((window) => {
        const group = rows.filter((row) => row.window === window);
        if (group.length === 0) return null;
        return (
          <section key={window} className="mt-8">
            <h2 className="text-lg font-semibold text-ink">{WINDOW_LABEL[window]} · {group.length}</h2>
            <ul className="mt-3 divide-y divide-rule border-y border-rule">
              {group.map((row) => {
                const link = httpsLink(row.official_source_url) || httpsLink(row.apply_url);
                const verified = row.last_verified_at || row.health_checked_at;
                return (
                  <li key={row.id} className="py-4 text-sm">
                    <Link href={`/dashboard/live-jobs/${row.id}`} className="text-[15px] font-medium text-ink">{row.title}</Link>
                    <p className="mt-1 text-muted">{row.company} · {row.country}</p>
                    <dl className="mt-2 grid gap-1 text-[13px] text-muted">
                      <div>Duration: {row.duration_text || "not stated"}.</div>
                      <div>{indiaEligibilityText(row.eligibility_for_india)}</div>
                      <div>Funding: {fundingText(row)}.</div>
                      <div>Accommodation: {row.accommodation_support || "not stated"}. Travel: {row.travel_support || "not stated"}.</div>
                      <div>Deadline: {row.application_deadline ? row.application_deadline.slice(0, 10) : "not stated"}.</div>
                      <div>Published: {row.published_at ? row.published_at.slice(0, 10) : "not stated"}. First stored: {row.discovered_at ? row.discovered_at.slice(0, 10) : "not stated"}.</div>
                      <div>Last verified: {verified ? verified.slice(0, 10) : "not recorded"}.</div>
                    </dl>
                    {link ? <a href={link} className="mt-2 inline-block text-primary" target="_blank" rel="noreferrer">Official application</a> : <p className="mt-2">No official link is stored.</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="mt-4 flex gap-4 text-sm">
        {page > 1 ? <Link href={internshipHref({ q, window: windowFilter, sort, page: page - 1 })} className="text-primary">Previous page</Link> : null}
        {rows.length === PAGE_SIZE ? <Link href={internshipHref({ q, window: windowFilter, sort, page: page + 1 })} className="text-primary">Next page</Link> : null}
      </p>
    </div>
  );
}

function internshipHref(query: { q: string; window: string; sort: string; page: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.window !== "all") params.set("window", query.window);
  if (query.sort !== "verified") params.set("sort", query.sort);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `/dashboard/internships?${text}` : "/dashboard/internships";
}

function httpsLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function fundingText(row: { funding_details: string | null; stipend_min: number | null; stipend_max: number | null; compensation_currency: string | null }) {
  if (row.funding_details) return row.funding_details;
  if (row.stipend_min != null) {
    const range = row.stipend_max != null ? `${row.stipend_min}–${row.stipend_max}` : String(row.stipend_min);
    return `stipend ${range} ${row.compensation_currency ?? ""}`.trim();
  }
  return "not stated";
}
