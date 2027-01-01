import Link from "next/link";
import { Suspense } from "react";
import { bookmarkUpcoming, requestProgrammeReminder } from "@/app/dashboard/actions";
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
  education_level: string | null;
  compensation_type: string | null;
  program_start_date: string | null;
};

type InternshipQuery = {
  ilike(column: string, pattern: string): InternshipQuery;
  eq(column: string, value: string): InternshipQuery;
  in(column: string, values: string[]): InternshipQuery;
  neq(column: string, value: string): InternshipQuery;
  not(column: string, operator: string, value: string | null): InternshipQuery;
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
  const requestedWindow = one(params.window);
  const windowFilter = requestedWindow === "open" || requestedWindow === "upcoming" || requestedWindow === "closing_soon" || requestedWindow === "closed" ? requestedWindow : "all";
  const sort = one(params.sort) === "deadline" ? "deadline" : "verified";
  const scope = one(params.scope) === "all" ? "all" : "international";
  const funding = one(params.funding) === "fully_funded" ? "fully_funded" : "";
  const degree = one(params.degree) === "undergraduate" ? "undergraduate" : "";
  const calendar = one(params.calendar) === "1";
  const notice = one(params.notice);
  const page = Math.max(1, Math.floor(Number(one(params.page)) || 1));
  const supabase = await createClient();
  // Conditional filters on this select exceed TypeScript's instantiation depth.
  let request = supabase
    .from("jobs")
    .select("id, title, company, country, duration_text, eligibility_for_india, funding_details, stipend_min, stipend_max, compensation_currency, accommodation_support, travel_support, application_deadline, official_source_url, apply_url, published_at, discovered_at, last_verified_at, health_checked_at, listing_status, availability_state, verification_status, opportunity_type, education_level, compensation_type, program_start_date")
    .in("opportunity_type", ["internship", "research_internship", "research_assistantship", "visiting_program", "fellowship"])
    .neq("source_ats", "mail") as unknown as InternshipQuery;
  if (scope !== "all") request = request.not("country", "is", null).neq("country", "India");
  if (q) request = request.ilike("title", `%${q}%`);
  if (funding) request = request.eq("compensation_type", funding);
  if (degree) request = request.ilike("education_level", `%${degree}%`);
  if (windowFilter === "open") {
    request = request.eq("verification_status", "verified_source").in("availability_state", ["open", "closing_soon"]).not("listing_status", "in", "(closed,expired,removed)");
  } else if (windowFilter === "closing_soon") {
    request = request.eq("verification_status", "verified_source").eq("availability_state", "closing_soon").not("listing_status", "in", "(closed,expired,removed)");
  } else if (windowFilter === "upcoming") {
    request = request.or("listing_status.eq.upcoming,availability_state.eq.upcoming");
  } else if (windowFilter === "closed") {
    request = request.or("listing_status.in.(closed,expired,removed),availability_state.in.(closed,expired,removed)");
  }
  request = sort === "deadline"
    ? request.order("application_deadline", { ascending: true, nullsFirst: false })
    : request.order("last_verified_at", { ascending: false, nullsFirst: false });
  const { data, error } = await request.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) {
    return <p className="mx-auto max-w-5xl px-4 py-10 text-sm" role="alert">The internship list could not be loaded.</p>;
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
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader
        title="International internships"
        description="Explore programmes abroad. Check eligibility and deadlines on the official site."
      />
      <nav aria-label="Internship filters" className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link href="/dashboard/internships?window=upcoming&scope=all" className="rounded-xl bg-primary-soft px-3 py-2 font-medium text-primary hover:underline">Upcoming programmes</Link>
        <Link href="/dashboard/internships?funding=fully_funded" className="rounded-xl bg-primary-soft px-3 py-2 font-medium text-primary hover:underline">Fully funded</Link>
        <Link href="/dashboard/internships?degree=undergraduate" className="rounded-xl bg-primary-soft px-3 py-2 font-medium text-primary hover:underline">Undergraduate eligible</Link>
        <Link href="/dashboard/internships?scope=international" className="rounded-xl bg-primary-soft px-3 py-2 font-medium text-primary hover:underline">International applications</Link>
        <Link href="/dashboard/internships?sort=deadline&calendar=1" className="rounded-xl bg-primary-soft px-3 py-2 font-medium text-primary hover:underline">Deadline calendar</Link>
      </nav>
      {notice === "saved" ? <p className="mt-3 text-sm text-muted">Saved. An upcoming programme is not an application.</p> : null}
      {notice === "reminder" ? <p className="mt-3 text-sm text-muted">Reminder saved in the app. No email was sent.</p> : null}
      {notice === "scheduled" ? <p className="mt-3 text-sm text-muted">Reminder saved in the app. Email was scheduled. This screen does not confirm that a message was sent.</p> : null}
      {notice === "queue" ? <p className="mt-3 text-sm text-warn">Reminder saved in the app. Email was not scheduled because the delivery queue could not be confirmed.</p> : null}
      {notice === "queue-cancel" ? <p className="mt-3 text-sm text-warn">Reminder saved in the app. Email cancellation could not be confirmed.</p> : null}
      {notice === "no-date" ? <p className="mt-3 text-sm text-muted">No opening or closing day is stored, so no reminder was created.</p> : null}
      {notice === "unsubscribed" ? <p className="mt-3 text-sm text-muted">Reminder email is unsubscribed. The in-app list was not changed.</p> : null}
      <form className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-rule bg-card p-4 text-sm" method="get">
        <label>Search titles
          <input name="q" defaultValue={q} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-3" />
        </label>
        <label>Status
          <select name="window" defaultValue={windowFilter} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-2">
            <option value="all">All stored</option>
            <option value="upcoming">Upcoming</option>
            <option value="open">Verified open</option>
            <option value="closing_soon">Closing soon</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label>Sort
          <select name="sort" defaultValue={sort} className="mt-1 block h-10 rounded-[9px] border border-rule bg-card px-2">
            <option value="verified">Last verified</option>
            <option value="deadline">Deadline</option>
          </select>
        </label>
        <button className="h-10 rounded-xl bg-primary px-5 font-semibold text-on-primary" type="submit">Apply filters</button>
      </form>
      <p className="mt-4 text-sm text-muted">
        {rows.length === 0
          ? "No stored rows match this page. Try a different title or status."
          : `${rows.length} programmes · Page ${page} · Upcoming programmes open later.`}
      </p>
      {calendar ? <DeadlineCalendar rows={rows} /> : null}
      {WINDOWS.map((window) => {
        const group = rows.filter((row) => row.window === window);
        if (group.length === 0) return null;
        return (
          <section key={window} className="mt-8">
            <h2 className="text-lg font-semibold text-ink">{WINDOW_LABEL[window]} · {group.length}</h2>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2">
              {group.map((row) => {
                const link = httpsLink(row.official_source_url) || httpsLink(row.apply_url);
                const verified = row.last_verified_at || row.health_checked_at;
                return (
                  <li key={row.id} className="rounded-2xl border border-rule bg-card p-5 text-sm hover:border-primary/50">
                    <Link href={`/dashboard/live-jobs/${row.id}`} className="text-base font-bold text-ink">{row.title}</Link>
                    <p className="mt-1 text-muted">{row.company} · {row.country}</p>
                    <div className="mt-3 grid gap-2 text-[13px] text-muted">
                      {row.duration_text && <div>{row.duration_text}</div>}
                      <div>{indiaEligibilityText(row.eligibility_for_india)}</div>
                      <div>Funding: {fundingText(row)}.</div>
                      <div className="font-medium text-ink">{row.application_deadline ? `Apply by ${row.application_deadline.slice(0, 10)}` : "Deadline not listed"}</div>
                      <details><summary className="cursor-pointer text-primary">Dates and support</summary>
                      <div>Accommodation: {row.accommodation_support || "not stated"}. Travel: {row.travel_support || "not stated"}.</div>
                      <div>Opens: {row.program_start_date ? row.program_start_date.slice(0, 10) : "not stated"}. Deadline: {row.application_deadline ? row.application_deadline.slice(0, 10) : "not stated"}.</div>
                      <div>Published: {row.published_at ? row.published_at.slice(0, 10) : "not stated"}. First stored: {row.discovered_at ? row.discovered_at.slice(0, 10) : "not stated"}.</div>
                      <div>Last verified: {verified ? verified.slice(0, 16).replace("T", " ") + " UTC" : "not recorded"}.</div>
                      </details>
                      {row.availability_state === "closing_soon" ? <div>Closing soon on the stored deadline.</div> : null}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-rule pt-3">
                      <form action={bookmarkUpcoming}>
                        <input type="hidden" name="job_id" value={row.id} />
                        <input type="hidden" name="window" value={windowFilter === "all" ? "" : windowFilter} />
                        <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary">Save</button>
                      </form>
                      {row.program_start_date || row.application_deadline ? (
                        <form action={requestProgrammeReminder}>
                          <input type="hidden" name="job_id" value={row.id} />
                          <input type="hidden" name="window" value={windowFilter === "all" ? "" : windowFilter} />
                          <button type="submit" className="text-primary">Request reminder</button>
                        </form>
                      ) : <span className="text-muted">No stated date for a reminder.</span>}
                    </div>
                    {link ? <a href={link} className="mt-2 inline-block text-primary" target="_blank" rel="noreferrer">Official application</a> : <p className="mt-2">No official link is stored.</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="mt-4 flex gap-4 text-sm">
        {page > 1 ? <Link href={internshipHref({ q, window: windowFilter, sort, scope, funding, degree, calendar, page: page - 1 })} className="text-primary">Previous page</Link> : null}
        {rows.length === PAGE_SIZE ? <Link href={internshipHref({ q, window: windowFilter, sort, scope, funding, degree, calendar, page: page + 1 })} className="text-primary">Next page</Link> : null}
      </p>
    </div>
  );
}

function DeadlineCalendar({ rows }: { rows: { id: string; title: string; application_deadline: string | null }[] }) {
  const groups = new Map<string, { id: string; title: string; day: string }[]>();
  for (const row of rows) {
    const day = row.application_deadline ? row.application_deadline.slice(0, 10) : "";
    const key = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day.slice(0, 7) : "not stated";
    const list = groups.get(key) ?? [];
    list.push({ id: row.id, title: row.title, day: day || "not stated" });
    groups.set(key, list);
  }
  return (
    <section className="mt-6">
      <h2 className="text-lg font-semibold text-ink">Deadline calendar</h2>
      <p className="mt-1 text-sm text-muted">Months on this page only. A blank deadline stays not stated.</p>
      <ul className="mt-3 grid gap-4 sm:grid-cols-2 text-sm">
        {[...groups.entries()].map(([month, items]) => (
          <li key={month} className="py-3">
            <p className="font-medium text-ink">{month}</p>
            {items.map((item) => <p key={item.id} className="mt-1 text-muted">{item.day} · {item.title}</p>)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function internshipHref(query: { q: string; window: string; sort: string; scope: string; funding: string; degree: string; calendar: boolean; page: number }) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.window !== "all") params.set("window", query.window);
  if (query.sort !== "verified") params.set("sort", query.sort);
  if (query.scope === "all") params.set("scope", "all");
  if (query.funding) params.set("funding", query.funding);
  if (query.degree) params.set("degree", query.degree);
  if (query.calendar) params.set("calendar", "1");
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
