import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { indiaEligibilityText, programmeWindow, type ProgrammeWindow } from "@/lib/career-platform";
import { requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";

const WINDOWS: ProgrammeWindow[] = ["open", "upcoming", "closed", "uncertain"];
const WINDOW_LABEL = { open: "Open", upcoming: "Upcoming", closed: "Closed", uncertain: "Uncertain" };

export default function InternshipsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading internships…</p>}>
      <Internships />
    </Suspense>
  );
}

async function Internships() {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .select("id, title, company, country, duration_text, eligibility_for_india, funding_details, stipend_min, stipend_max, compensation_currency, accommodation_support, travel_support, application_deadline, official_source_url, apply_url, last_verified_at, health_checked_at, listing_status, availability_state, verification_status, opportunity_type")
    .in("opportunity_type", ["internship", "research_internship", "research_assistantship", "visiting_program", "fellowship"])
    .not("country", "is", null)
    .neq("country", "India")
    .neq("source_ats", "mail")
    .order("last_verified_at", { ascending: false, nullsFirst: false })
    .limit(80);
  if (error) throw new Error(error.message);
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
      <p className="mt-4 text-sm text-muted">
        Showing {rows.length} stored rows. Listings without a country are omitted. Nothing here promises eligibility or selection.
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
    </div>
  );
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
