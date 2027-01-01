import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { followOrganization, unfollowOrganization } from "@/app/dashboard/actions";
import { HealthMark } from "@/components/health-mark";
import { PageHeader } from "@/components/page-header";
import { requestTime, requireUser } from "@/lib/dashboard-data";
import { createClient } from "@/lib/supabase/server";

export default function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading organization…</p>}>
      <Organization params={params} />
    </Suspense>
  );
}

async function Organization({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    notFound();
  }
  const { user } = await requireUser();
  const supabase = await createClient();
  const [organization, openings, jobs, follow, sources, now] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, website, organization_type, industry, headquarters, country, careers_url, last_hiring_verified_at, verified_active_openings")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", id)
      .eq("verification_status", "verified_source")
      .in("availability_state", ["open", "closing_soon"])
      .neq("source_ats", "mail"),
    supabase
      .from("jobs")
      .select("id, title, city, country, availability_state, listing_status, link_health, health_checked_at, health_evidence, application_deadline, verification_status")
      .eq("organization_id", id)
      .neq("source_ats", "mail")
      .order("posted_at", { ascending: false })
      .limit(20),
    supabase
      .from("organization_follows")
      .select("organization_id")
      .eq("user_id", user.id)
      .eq("organization_id", id)
      .maybeSingle(),
    supabase
      .from("sources")
      .select("last_successful_at, enabled")
      .eq("organization_id", id)
      .order("last_successful_at", { ascending: false })
      .limit(1),
    requestTime(),
  ]);
  if (organization.error || openings.error || jobs.error || follow.error || sources.error) {
    throw new Error(organization.error?.message ?? openings.error?.message ?? jobs.error?.message ?? follow.error?.message ?? sources.error?.message);
  }
  if (!organization.data) {
    notFound();
  }
  const org = organization.data;
  const openCount = openings.count ?? 0;
  const following = Boolean(follow.data);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <PageHeader title={org.name} description={org.organization_type.replaceAll("_", " ")} />
      <p className="mt-3 text-sm">
        <Link href="/dashboard/organizations" className="text-primary">All organizations</Link>
      </p>
      <dl className="mt-6 space-y-2 text-sm text-ink">
        <Fact label="Website" value={org.website} href={org.website} />
        <Fact label="Careers page" value={org.careers_url} href={org.careers_url} />
        <Fact label="Industry" value={org.industry} />
        <Fact label="Location" value={[org.headquarters, org.country].filter(Boolean).join(", ") || null} />
        <div>
          <dt className="text-[13px] text-muted">Verified open roles</dt>
          <dd className="mt-1">
            {openCount > 0
              ? `Hiring now. ${openCount} stored ${openCount === 1 ? "role is" : "roles are"} open or closing soon after a health check.`
              : "No verified active vacancy is stored. This page does not say the organization is hiring."}
          </dd>
        </div>
        <Fact label="Last hiring verification" value={org.last_hiring_verified_at ? org.last_hiring_verified_at.slice(0, 10) : null} />
        <Fact label="Last successful sync" value={sources.data?.[0]?.last_successful_at ? sources.data[0].last_successful_at.slice(0, 10) : null} />
      </dl>
      <form action={following ? unfollowOrganization : followOrganization} className="mt-4">
        <input type="hidden" name="organization_id" value={org.id} />
        <button type="submit" className="text-sm text-primary">{following ? "Unfollow" : "Follow"}</button>
      </form>
      <p className="mt-2 text-sm text-muted">A follow notifies you in the app when a new verified open role is stored. Email is not sent.</p>
      <h2 className="mt-8 text-base font-semibold">Stored roles</h2>
      {(jobs.data ?? []).length === 0 ? (
        <p className="mt-2 text-sm text-muted">No jobs are linked to this organization.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule border-y border-rule">
          {(jobs.data ?? []).map((job) => (
            <li key={job.id} className="py-3">
              <Link href={`/dashboard/live-jobs/${job.id}`} className="text-base font-medium text-ink">{job.title}</Link>
              <p className="mt-1 text-[13px] text-muted">{[job.city, job.country].filter(Boolean).join(" · ")}</p>
              <p className="mt-1 text-sm">
                <HealthMark
                  availability={job.availability_state}
                  linkHealth={job.link_health}
                  checkedAt={job.health_checked_at}
                  evidence={job.health_evidence}
                  deadline={job.application_deadline}
                  listingStatus={job.listing_status}
                  now={now}
                />
                {job.health_checked_at ? null : <span className="text-muted">Not checked yet.</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Fact({ label, value, href }: { label: string; value: string | null; href?: string | null }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1">
        {value && href && /^https:\/\//i.test(href) ? (
          <a className="text-primary" href={href} target="_blank" rel="noreferrer">{value}</a>
        ) : (
          value || "Not stored."
        )}
      </dd>
    </div>
  );
}
