import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { dedupeStartups, hiringStatus, type StartupRow } from "@/lib/career-platform";
import { requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";

export default function StartupsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading startups…</p>}>
      <Startups />
    </Suspense>
  );
}

async function Startups() {
  await requireUser();
  const supabase = await createClient();
  const { data: orgs, error: orgError } = await supabase
    .from("organizations")
    .select("id, name, organization_type, industry, headquarters, country, careers_url, verified_active_openings, last_hiring_verified_at")
    .eq("organization_type", "startup")
    .order("name")
    .limit(100);
  if (orgError) throw new Error(orgError.message);
  const ids = (orgs ?? []).map((org) => org.id);
  const jobResult = ids.length === 0
    ? null
    : await supabase
      .from("jobs")
      .select("company, organization_id, organization_type, company_type, opportunity_type, experience_band, work_arrangement, verification_status, availability_state, listing_status, is_stale, apply_url, official_source_url, last_verified_at")
      .in("organization_id", ids)
      .neq("source_ats", "mail")
      .limit(1000);
  if (jobResult?.error) throw new Error(jobResult.error.message);
  const jobs = jobResult?.data ?? [];

  const byOrg = new Map<string, (typeof jobs)[number][]>();
  for (const job of jobs) {
    if (!job.organization_id) continue;
    const list = byOrg.get(job.organization_id) ?? [];
    list.push(job);
    byOrg.set(job.organization_id, list);
  }
  const rows: StartupRow[] = [];
  for (const org of orgs ?? []) {
    const sample = byOrg.get(org.id) ?? [];
    rows.push(companyRow(org.name, "startup", sample, {
      industry: org.industry,
      location: [org.headquarters, org.country].filter(Boolean).join(", ") || null,
      careersUrl: org.careers_url,
      verifiedAt: org.last_hiring_verified_at,
      openVacancies: org.verified_active_openings ?? countOpen(sample),
    }));
  }
  const directory = dedupeStartups(rows);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Startup hiring"
        description="Only organizations stored as startups. A job label does not move an employer onto this list."
      />
      <p className="mt-4 text-sm text-muted">
        {directory.length === 0
          ? "No stored organization has startup evidence. Employers stay off this list."
          : `${directory.length} stored startup organizations. Fresher, internship, and remote counts use at most 1,000 of their job rows. Hiring now uses the verified opening count.`}
      </p>
      <ul className="mt-6 divide-y divide-rule border-y border-rule">
        {directory.map((row) => (
          <li key={row.name} className="py-4 text-sm">
            <h2 className="text-[15px] font-medium text-ink">{row.name}</h2>
            <p className="mt-1 text-muted">{[row.industry, row.location].filter(Boolean).join(" · ") || "Industry and location are not stored."}</p>
            <p className="mt-2 text-[13px] text-muted">{hiringStatus(row.openVacancies)}</p>
            <p className="text-[13px] text-muted">Fresher roles in this sample: {row.fresher}. Internships: {row.internships}. Remote: {row.remote}.</p>
            <p className="text-[13px] text-muted">Verification date: {row.verifiedAt ? row.verifiedAt.slice(0, 10) : "not recorded"}.</p>
            {row.careersUrl ? <a href={row.careersUrl} className="mt-2 inline-block text-primary" target="_blank" rel="noreferrer">Careers page</a> : null}
            {row.applyLinks.map((link) => <a key={link} href={link} className="mt-1 block text-primary" target="_blank" rel="noreferrer">Official application</a>)}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm"><Link href="/dashboard/organizations?type=startup" className="text-primary">Organization records</Link></p>
    </div>
  );
}

function countOpen(jobs: { verification_status: string | null; availability_state: string | null; listing_status: string | null; is_stale: boolean | null }[]) {
  return jobs.filter((job) =>
    job.verification_status === "verified_source" &&
    (job.availability_state === "open" || job.availability_state === "closing_soon") &&
    !["closed", "expired", "removed"].includes(job.listing_status ?? "") &&
    !job.is_stale,
  ).length;
}

function companyRow(
  name: string,
  organizationType: string | null,
  sample: { company_type: string | null; opportunity_type: string | null; experience_band: string | null; work_arrangement: string | null; verification_status: string | null; availability_state: string | null; listing_status: string | null; is_stale: boolean | null; apply_url: string | null; official_source_url: string | null }[],
  facts: { industry: string | null; location: string | null; careersUrl: string | null; verifiedAt: string | null; openVacancies: number },
): StartupRow {
  const open = sample.filter((job) => countOpen([job]) === 1);
  return {
    name,
    organizationType,
    companyType: sample.find((job) => job.company_type)?.company_type ?? (organizationType === "startup" ? "High-Growth Startup" : null),
    industry: facts.industry,
    location: facts.location,
    careersUrl: httpsLink(facts.careersUrl),
    verifiedAt: facts.verifiedAt,
    openVacancies: facts.openVacancies,
    fresher: open.filter((job) => /fresher|0-1/i.test(job.experience_band ?? "")).length,
    internships: open.filter((job) => job.opportunity_type === "internship" || job.opportunity_type === "research_internship").length,
    remote: open.filter((job) => job.work_arrangement === "remote").length,
    applyLinks: [...new Set(sample.map((job) => httpsLink(job.official_source_url) || httpsLink(job.apply_url)).filter((link): link is string => Boolean(link)))].slice(0, 3),
  };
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
