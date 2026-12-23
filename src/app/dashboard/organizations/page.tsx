import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { requestTime, requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";

const PAGE_SIZE = 40;
const TYPES = [
  "employer",
  "startup",
  "university",
  "research_institute",
  "government",
  "accelerator",
  "investor",
  "scholarship_provider",
  "fellowship_provider",
  "other",
] as const;

export default function OrganizationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading organizations…</p>}>
      <Organizations searchParams={searchParams} />
    </Suspense>
  );
}

async function Organizations({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const params = await searchParams;
  const q = clean(one(params.q));
  const country = clean(one(params.country));
  const type = TYPES.includes(one(params.type) as (typeof TYPES)[number]) ? one(params.type) : "";
  const hiring = HIRING.includes(one(params.hiring) as (typeof HIRING)[number]) ? one(params.hiring) : "";
  const page = Math.max(1, Number(one(params.page)) || 1);
  const supabase = await createClient();
  const matchedIds = await hiringOrganizationIds(supabase, hiring);
  let request = supabase
    .from("organizations")
    .select("id, name, organization_type, industry, headquarters, country, careers_url, verified_active_openings, created_at", { count: "exact" });
  if (q) {
    request = request.ilike("name", `%${q}%`);
  }
  if (country) {
    request = request.ilike("country", country);
  }
  if (type) {
    request = request.eq("organization_type", type);
  }
  if (hiring === "now" || hiring === "new") {
    request = request.gt("verified_active_openings", 0);
  }
  if (hiring === "added" || hiring === "new") {
    request = request.gte("created_at", new Date(await requestTime() - 14 * 24 * 60 * 60 * 1000).toISOString());
  }
  if (matchedIds) {
    request = matchedIds.length === 0 ? request.in("id", ["00000000-0000-0000-0000-000000000000"]) : request.in("id", matchedIds);
  }
  const { data, error, count } = await request.order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) {
    throw new Error(error.message);
  }
  const rows = data ?? [];
  const ids = rows.map((row) => row.id);
  const openByOrg = new Map<string, number>();
  if (ids.length > 0) {
    const openings = await supabase
      .from("jobs")
      .select("organization_id")
      .in("organization_id", ids)
      .eq("verification_status", "verified_source")
      .in("availability_state", ["open", "closing_soon"])
      .neq("source_ats", "mail");
    if (openings.error) {
      throw new Error(openings.error.message);
    }
    for (const job of openings.data ?? []) {
      if (job.organization_id) {
        openByOrg.set(job.organization_id, (openByOrg.get(job.organization_id) ?? 0) + 1);
      }
    }
  }
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Organizations"
        description="Stored records only. Hiring now requires a health check that left a verified open role. A remote listing is not treated as open to applicants in India unless that posting says so."
      />
      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {HIRING_LINKS.map(([value, label]) => (
          <Link key={value || "all"} href={href(q, country, type, 1, value)} className={hiring === value ? "text-ink" : "text-primary"}>
            {label}
          </Link>
        ))}
      </p>
      <form method="get" className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Organization name</span>
          <input name="q" defaultValue={q} placeholder="Name" className="h-10 w-full rounded-lg border border-rule bg-card px-3 text-sm" />
        </label>
        <label>
          <span className="sr-only">Country</span>
          <input name="country" defaultValue={country} placeholder="Country" className="h-10 w-full rounded-lg border border-rule bg-card px-3 text-sm sm:w-36" />
        </label>
        <label>
          <span className="sr-only">Type</span>
          <select name="type" defaultValue={type} className="h-10 rounded-lg border border-rule bg-card px-3 text-sm">
            <option value="">Any type</option>
            {TYPES.map((item) => (
              <option key={item} value={item}>{item.replaceAll("_", " ")}</option>
            ))}
          </select>
        </label>
        {hiring ? <input type="hidden" name="hiring" value={hiring} /> : null}
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm text-paper">Search</button>
      </form>
      <p className="mt-4 font-mono text-[12px] text-muted">{total} stored</p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No organizations match this search.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule border-y border-rule">
          {rows.map((org) => {
            const open = openByOrg.get(org.id) ?? 0;
            return (
              <li key={org.id} className="py-4">
                <Link href={`/dashboard/organizations/${org.id}`} className="text-[15px] font-medium text-ink">{org.name}</Link>
                <p className="mt-1 font-mono text-[12px] text-muted">
                  {org.organization_type.replaceAll("_", " ")}
                  {org.country ? ` · ${org.country}` : ""}
                  {org.headquarters ? ` · ${org.headquarters}` : ""}
                  {org.industry ? ` · ${org.industry}` : ""}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {open > 0
                    ? `Hiring now. ${open} verified open ${open === 1 ? "role" : "roles"} after a health check.`
                    : "No verified active vacancy is stored."}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 ? (
        <p className="mt-4 flex gap-4 text-sm">
          {page > 1 ? <Link className="text-primary" href={href(q, country, type, page - 1, hiring)}>Previous</Link> : null}
          {page < pages ? <Link className="text-primary" href={href(q, country, type, page + 1, hiring)}>Next</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

const HIRING = ["now", "new", "interns", "freshers", "remote", "added"] as const;
const HIRING_LINKS: [string, string][] = [
  ["", "All"],
  ["now", "Hiring now"],
  ["new", "Newly hiring"],
  ["interns", "Hiring interns"],
  ["freshers", "Hiring freshers"],
  ["remote", "Remote openings"],
  ["added", "Recently added"],
];

function href(q: string, country: string, type: string, page: number, hiring = "") {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (country) params.set("country", country);
  if (type) params.set("type", type);
  if (hiring) params.set("hiring", hiring);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/dashboard/organizations?${query}` : "/dashboard/organizations";
}

async function hiringOrganizationIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hiring: string,
): Promise<string[] | null> {
  if (hiring !== "interns" && hiring !== "freshers" && hiring !== "remote") {
    return null;
  }
  const ids = new Set<string>();
  for (let from = 0; from < 4000; from += 1000) {
    let query = supabase
      .from("jobs")
      .select("organization_id")
      .eq("verification_status", "verified_source")
      .in("availability_state", ["open", "closing_soon"])
      .not("organization_id", "is", null);
    if (hiring === "interns") {
      query = query.in("opportunity_type", ["internship", "research_internship"]);
    } else if (hiring === "freshers") {
      query = query.eq("experience_band", "Fresher / 0-1 yr");
    } else {
      query = query.eq("work_arrangement", "remote");
    }
    const { data, error } = await query.range(from, from + 999);
    if (error) {
      throw new Error(error.message);
    }
    for (const row of data ?? []) {
      if (row.organization_id) ids.add(row.organization_id);
    }
    if ((data ?? []).length < 1000) break;
  }
  return [...ids];
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function clean(value: string) {
  return value.replace(/[%_]/g, "").trim().slice(0, 80);
}
