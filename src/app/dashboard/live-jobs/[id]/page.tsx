import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { TrackButtons } from "@/components/track-buttons";
import { PageHeader } from "@/components/page-header";
import { HealthMark } from "@/components/health-mark";
import { ReferralPanel } from "@/components/referral-panel";
import { loadJobById, loadProfile, loadRelatedJobs, loadTrackedStatuses, requestTime, requireUser } from "@/lib/dashboard-data";
import { explainMatch, referralDraft, sourceProvenance } from "@/lib/health";
import { fundingLabel, actionLabel, jobToFacts, profileHasPreferences, scoreOpportunity, type OpportunityType, type StudentProfile } from "@/lib/opportunity";
import type { Job } from "@/lib/types/database";
import { postedLabel } from "@/lib/jobs";

export default function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading opportunity…</p>}>
      <Opportunity params={params} />
    </Suspense>
  );
}

async function Opportunity({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    notFound();
  }
  const { user } = await requireUser();
  const [job, tracked, profile, now] = await Promise.all([loadJobById(id), loadTrackedStatuses(user.id), loadProfile(user.id), requestTime()]);
  if (!job || job.source_ats === "mail") {
    notFound();
  }
  const related = await loadRelatedJobs(job.company, job.id);
  const source = job.official_source_url || job.apply_url;
  const funding = fundingLabel(job.compensation_type);
  const verified = job.verification_status === "verified_source";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <PageHeader title={job.title} description={`${job.company}${job.country ? ` · ${job.country}` : ""} · ${job.city}`} />
      <p className="mt-3 text-sm text-muted">
        <Link href="/dashboard/live-jobs?category=all" className="text-primary">Back to jobs</Link>
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <TrackButtons
          jobId={job.id}
          applicationId={tracked.get(job.id)?.applicationId ?? null}
          status={tracked.get(job.id)?.status ?? null}
          applyUrl={job.apply_url} availability={job.availability_state} listingStatus={job.listing_status}
          actionLabel={actionLabel(job.opportunity_type as OpportunityType)}
        />
        <Link href={`/dashboard/ats-studio?job=${job.id}`} className="inline-flex h-10 items-center rounded-xl bg-primary-soft px-4 text-sm font-semibold text-primary hover:underline">
          Check my resume
        </Link>
        <a href={job.apply_url} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center text-sm font-medium text-primary">
          Official application
        </a>
      </div>
      <div className="mt-8 space-y-8 text-sm leading-6 text-ink">
        <Section title="About this role">
          <p>{job.description_snippet || "No summary is stored."}</p>
          <p className="text-muted">This is a short factual extract. Read the official page before you apply.</p>
        </Section>
        <Section title="Organization">
          <p>{job.company}</p>
          <p>{job.organization_type ? `Organization type: ${job.organization_type.replaceAll("_", " ")}.` : "Organization type is not stored."}</p>
          <p>{job.city}{job.country ? `, ${job.country}` : ""}</p>
        </Section>
        <Section title="Research area">
          <p>{job.research_fields.length > 0 ? job.research_fields.join(", ") : "Research field is not stated on the stored page."}</p>
          <p>{job.role_category === "Not stated" ? "Department is not stated." : job.role_category}</p>
        </Section>
        <Section title="Eligibility">
          <p>{job.education_level ? `Academic level stated: ${job.education_level}.` : "Academic level is not stated."}</p>
          <p>
            {job.eligibility_for_india === "stated_open"
              ? "The source says applicants from India can apply."
              : job.eligibility_for_india === "stated_restricted"
                ? "The source says applicants from India are not eligible."
                : "Eligibility for Indian applicants is not stated. That is not a rejection and not an acceptance."}
          </p>
          <p>{job.eligible_countries.length > 0 ? `Eligible countries named: ${job.eligible_countries.join(", ")}.` : "No eligible-country list is stored."}</p>
        </Section>
        <Section title="Funding and benefits">
          <p>{funding ?? "Funding is not specified."} {job.funding_details ?? ""}</p>
          <p>{job.stipend_min != null ? `Stipend stated: ${job.stipend_min} ${job.compensation_currency ?? ""}.` : "No stipend amount is stated."}</p>
          <p>Travel: {job.travel_support ?? "not stated"}. Accommodation: {job.accommodation_support ?? "not stated"}. Visa: {job.visa_support ?? "not stated"}.</p>
          <p>A stipend is not labeled fully funded unless the source says fully funded.</p>
        </Section>
        <Section title="Duration and dates">
          <p>{job.duration_text ? `Duration: ${job.duration_text}.` : "Duration is not stated."}</p>
          <p>{job.program_start_date ? `Program start: ${job.program_start_date.slice(0, 10)}.` : "Program start date is not stated."}</p>
          <p>
            {job.deadline_state === "rolling"
              ? "Applications are described as rolling. No single deadline is stored."
              : job.application_deadline
                ? `Application deadline: ${job.application_deadline.slice(0, 10)}${job.deadline_timezone ? ` (${job.deadline_timezone})` : ""}.`
                : "Application deadline is unknown. Last year's date is not reused."}
          </p>
          <p>Listing state: {job.listing_status.replaceAll("_", " ")}. {job.is_stale ? "Hidden from the active Explore list." : "Shown in the active Explore list."}</p>
          {job.deadline_conflict ? <p>{job.deadline_conflict}</p> : null}
        </Section>
        <Section title="Required documents">
          {job.required_documents.length === 0 ? (
            <p>The stored page does not say which documents are required.</p>
          ) : (
            <ul className="list-disc pl-5">
              {job.required_documents.map((item) => (
                <li key={item}>{item} — required on the source. Saving a file in Grow Track does not submit it.</li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Application procedure">
          <p>Open the official application page and follow the form on that site. Opening it here records Application started only after you use the track action. It does not mark the application as submitted.</p>
        </Section>
        <Section title="Official source">
          <p>{verified ? "Fetched from the official source below." : "This record is not marked verified."}</p>
          <p><a href={source} className="text-primary" target="_blank" rel="noreferrer">{source}</a></p>
          <p>Portal: {job.source_portal}.</p>
        </Section>
        <Section title="Verification">
          <p>{sourceProvenance({ sourceAts: job.source_ats, verificationStatus: job.verification_status, organizationType: job.organization_type })}.</p>
          <p>Source trust: {job.verification_status.replaceAll("_", " ")}.</p>
          <p>
            <HealthMark availability={job.availability_state} linkHealth={job.link_health} checkedAt={job.health_checked_at} evidence={job.health_evidence} deadline={job.application_deadline} listingStatus={job.listing_status} now={now} />
            {job.health_checked_at ? null : " The health agent has not checked this link yet."}
          </p>
          {job.health_evidence ? <p>{job.health_evidence}</p> : null}
          <p>{job.published_at ? `Originally published ${job.published_at.slice(0, 10)}.` : `Source date ${job.posted_at.slice(0, 10)}. Grow Track does not treat the day it stored this row as the publication date.`}</p>
          <p>{job.discovered_at ? `First stored by Grow Track ${job.discovered_at.slice(0, 10)}.` : "Discovery time is not recorded."}</p>
          <p>{job.last_verified_at ? `Last source verification ${postedLabel(job.last_verified_at, now).replace(/^Posted /, "")}.` : "Last source verification time is not recorded."}</p>
          <p>{job.health_checked_at ? `Link checked ${postedLabel(job.health_checked_at, now).replace(/^Posted /, "")}.` : null}</p>
          {job.organization_id ? <p><Link href={`/dashboard/organizations/${job.organization_id}`} className="text-primary">Organization record</Link></p> : null}
        </Section>
        <Fit job={job} profile={profile?.student_profile_json ?? null} />
        <MatchCalculation job={job} profile={profile?.student_profile_json ?? null} now={now} />
        <ReferralPanel
          applicationId={tracked.get(job.id)?.applicationId ?? null}
          company={job.company}
          draft={referralDraft({ title: job.title, company: job.company, skills: profile?.student_profile_json.skills ?? [] })}
        />
        <Section title="Related opportunities">
          {related.length === 0 ? <p>No other stored records from {job.company}.</p> : (
            <ul className="space-y-2">
              {related.map((item) => (
                <li key={item.id}>
                  <Link href={`/dashboard/live-jobs/${item.id}`} className="text-primary">{item.title}</Link>
                  <span className="text-muted"> · {item.listing_status.replaceAll("_", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}

function MatchCalculation({ job, profile, now }: { job: Job; profile: StudentProfile | null; now: number }) {
  if (!profile || !profileHasPreferences(profile)) {
    return <Section title="Match calculation"><p>Save skills, a role, or a location before an overlap is calculated. No eligibility is assumed.</p></Section>;
  }
  const score = scoreOpportunity(profile, jobToFacts(job), now);
  return (
    <Section title="Match calculation">
      <p>{score.excluded ? "This listing is left out of recommendations." : score.blocked ? "A stated eligibility rule conflicts, so no percentage is shown." : score.percent === null ? "No overlap percentage." : `${score.percent}% overlap.`}</p>
      {score.calculation.length > 0 ? (
        <ul className="list-disc pl-5">
          {score.calculation.map((line) => <li key={line.label}>{line.label}: {line.matched}% of its {line.weight}-point share. {line.detail}</li>)}
        </ul>
      ) : null}
      <p>{score.missing.length ? `Required skills not listed in your profile: ${score.missing.join(", ")}.` : "No missing required skill is stored."}</p>
      {score.reasons.map((reason) => <p key={reason}>{reason}</p>)}
      <p>{job.application_deadline ? `Deadline ${job.application_deadline.slice(0, 10)}.` : "No deadline is stored."}</p>
    </Section>
  );
}

function Fit({
  job,
  profile,
}: {
  job: { title: string; description_snippet: string | null; required_skills: string[]; research_fields: string[]; education_level: string | null; country: string | null };
  profile: { skills: string[]; degree: string; preferredCountries: string[]; researchInterests: string[] } | null;
}) {
  const match = explainMatch({
    profileSkills: profile?.skills ?? [],
    degree: profile?.degree ?? "",
    preferredCountries: profile?.preferredCountries ?? [],
    interests: profile?.researchInterests ?? [],
    title: job.title,
    description: job.description_snippet ?? "",
    requiredSkills: job.required_skills,
    researchFields: job.research_fields,
    educationLevel: job.education_level,
    country: job.country,
  });
  return (
    <Section title="Fit">
      <p>{match.percent === null ? "No match percentage." : `Skill overlap ${match.percent}%.`}</p>
      <p>{match.matchedSkills.length ? `Matching stated skills: ${match.matchedSkills.join(", ")}.` : "No stated required skill matched."}</p>
      <p>{match.missingSkills.length ? `Required skills not listed in your profile: ${match.missingSkills.join(", ")}.` : "No missing required skill is stored."}</p>
      {match.notes.map((note) => <p key={note}>{note}</p>)}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-2 space-y-1 text-muted">{children}</div>
    </section>
  );
}
