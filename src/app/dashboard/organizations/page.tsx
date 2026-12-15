import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/dashboard-data";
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
  const page = Math.max(1, Number(one(params.page)) || 1);
  const supabase = await createClient();
  let request = supabase
    .from("organizations")
    .select("id, name, organization_type, industry, headquarters, country, careers_url", { count: "exact" });
  if (q) {
    request = request.ilike("name", `%${q}%`);
  }
  if (country) {
    request = request.ilike("country", country);
  }
  if (type) {
    request = request.eq("organization_type", type);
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
        description="Stored records only. A company is not described as hiring unless a health check left a verified open role."
      />
      <form method="get" className="mt-6 flex flex-col gap-2 sm:flex-row">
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
                    ? `${open} verified open ${open === 1 ? "role" : "roles"} after a health check.`
                    : "No verified active vacancy is stored."}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 ? (
        <p className="mt-4 flex gap-4 text-sm">
          {page > 1 ? <Link className="text-primary" href={href(q, country, type, page - 1)}>Previous</Link> : null}
          {page < pages ? <Link className="text-primary" href={href(q, country, type, page + 1)}>Next</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

function href(q: string, country: string, type: string, page: number) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (country) params.set("country", country);
  if (type) params.set("type", type);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/dashboard/organizations?${query}` : "/dashboard/organizations";
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function clean(value: string) {
  return value.replace(/[%_]/g, "").trim().slice(0, 80);
}
