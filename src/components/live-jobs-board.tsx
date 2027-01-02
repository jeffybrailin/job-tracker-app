"use client";

import Link from "next/link";
import { useState } from "react";
import { useActionState } from "react";
import { dismissOpportunity, importOpportunity, type ProfileActionState } from "@/app/dashboard/actions";
import { HealthMark } from "@/components/health-mark";
import { TrackButtons } from "@/components/track-buttons";
import { explainEmptyResult } from "@/lib/empty-board";
import { sourceProvenance } from "@/lib/health";
import { Button } from "@/components/ui/button";
import { EXPERIENCE_BANDS, INDIA_CITIES, platformLabel, timingLabel } from "@/lib/jobs";
import { BOARD_PROVIDERS, IT_FAMILIES } from "@/lib/it-discovery";
import { EXPLORE_CATEGORIES, FUNDING_TYPES, RESEARCH_FIELD_TAGS, actionLabel, defaultCityForCategory, fundingLabel, type OpportunityType } from "@/lib/opportunity";
import type { ApplicationStatus, Job } from "@/lib/types/database";

type BoardFilters = {
  q: string;
  city: string;
  experience: string;
  freshness: string;
  category: string;
  sort: string;
  country: string;
  field: string;
  funding: string;
  eligibility: string;
  degree: string;
  duration: string;
  stipend: string;
  starts: string;
  availability: string;
  arrangement: string;
  deadline: string;
  itFamily: string;
  itLevel: string;
  provider: string;
  paid: string;
  outside: string;
  verified: string;
  company: string;
  direct: string;
};

const QUICK_FILTERS: { label: string; patch: Partial<BoardFilters> }[] = [
  { label: "Fresh today", patch: { freshness: "today", verified: "" } },
  { label: "Newly discovered today", patch: { freshness: "discovered", verified: "" } },
  { label: "Last 24 hours", patch: { freshness: "24h", verified: "" } },
  { label: "Discovered in 7 days", patch: { freshness: "discovered7d", verified: "" } },
  { label: "Verified recently", patch: { verified: "7d", city: "all", freshness: "active" } },
  { label: "India remote", patch: { category: "remote", city: "all", verified: "" } },
  { label: "Startup hiring", patch: { category: "startups", availability: "confirmed", city: "all", verified: "" } },
  { label: "Fresher-friendly", patch: { experience: "Fresher / 0-1 yr", verified: "" } },
  { label: "Closing soon", patch: { availability: "closing_soon", city: "all", verified: "" } },
];

const initial: ProfileActionState = {};

export function LiveJobsBoard({
  jobs,
  tracked,
  applicationIds,
  now,
  total,
  page,
  filters,
  reasons,
  forYouReady,
}: {
  jobs: Job[];
  tracked: Record<string, ApplicationStatus>;
  applicationIds: Record<string, string>;
  now: number;
  total: number;
  page: number;
  filters: BoardFilters;
  reasons: Record<string, string[]>;
  forYouReady: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [imported, importAction, importPending] = useActionState(importOpportunity, initial);
  const visible = jobs;
  const pages = Math.max(1, Math.ceil(total / 40));
  const open = jobs.find((job) => job.id === openId) ?? null;
  const category = filters.category || "it";
  const primaryCategories = EXPLORE_CATEGORIES.filter((item) => ["it", "for-you", "all", "internships", "remote"].includes(item.id));
  const moreCategories = EXPLORE_CATEGORIES.filter((item) => !primaryCategories.includes(item));

  return (
    <div>
      <nav aria-label="Opportunity categories" className="flex flex-wrap gap-2 pb-2">
        {primaryCategories.map((item) => {
          const active = category === item.id;
          return (
            <Link
              key={item.id}
              href={pageHref({ ...filters, category: item.id, city: filters.city === defaultCityForCategory(category) ? "" : filters.city, itFamily: "", itLevel: "" }, 1)}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 rounded-[9px] px-3 py-1.5 text-sm ${active ? "bg-primary text-on-primary" : "border border-rule bg-card text-ink hover:border-primary"}`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <details className="mb-3 text-sm" open={moreCategories.some((item) => item.id === category) || undefined}>
        <summary className="cursor-pointer text-muted">More categories</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {moreCategories.map((item) => (
            <Link key={item.id} aria-current={category === item.id ? "page" : undefined} href={pageHref({ ...filters, category: item.id, city: "", itFamily: "", itLevel: "" }, 1)}
              className={`rounded-lg px-3 py-1.5 ${category === item.id ? "bg-primary text-on-primary" : "bg-surface text-ink"}`}>{item.label}</Link>
          ))}
        </div>
      </details>
      {category === "for-you" ? (
        <h2 className="mb-3 text-base font-semibold text-ink">Recommended for you</h2>
      ) : null}
      <form key={JSON.stringify(filters)} method="get" className="grid grid-cols-2 gap-3 rounded-2xl border border-rule bg-card p-4 md:grid-cols-[1fr_1fr_1fr_auto]">
        <input type="hidden" name="category" value={category} />
        {filters.paid === "yes" ? <input type="hidden" name="paid" value="yes" /> : null}
        {filters.outside === "India" ? <input type="hidden" name="outside" value="India" /> : null}
        <label className="order-first col-span-2 min-w-0 text-sm text-ink">Search
          <input name="q" defaultValue={filters.q} placeholder="Title, company, skill, or place" list="explore-suggestions" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          <datalist id="explore-suggestions">
            {[...new Set(jobs.flatMap((job) => [job.company, job.title]))].slice(0, 12).map((item) => <option key={item} value={item} />)}
          </datalist>
        </label>
        <label className="min-w-0 text-sm text-ink max-[380px]:col-span-full">Location
          <select name="city" defaultValue={filters.city || defaultCityForCategory(category)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="india">India</option>
            <option value="all">All stored locations</option>
            {INDIA_CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2 max-[380px]:col-span-full">
          <Button type="submit" className="min-w-0 flex-1 px-2">Search</Button>
          <Link href="/dashboard/live-jobs" className="inline-flex h-10 shrink-0 items-center rounded-lg border border-rule px-3 text-sm text-muted">Reset</Link>
        </div>
        <details className="col-span-full min-w-0 border-t border-rule pt-3">
          <summary className="cursor-pointer text-sm font-medium text-muted">Filters{[filters.itFamily, filters.itLevel, filters.experience, filters.freshness !== "active", filters.sort !== "published", filters.provider, filters.availability, filters.country, filters.field, filters.funding, filters.eligibility, filters.degree, filters.duration, filters.stipend, filters.arrangement, filters.deadline, filters.starts, filters.verified, filters.paid, filters.outside, filters.company, filters.direct].some(Boolean) && " · Active"}</summary>
          <p className="mt-2 text-sm text-muted">Latest updates across all categories in the past 24 hours</p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm font-medium text-ink">
            <Link className="hover:underline" href="/dashboard/live-jobs?category=all&city=india&freshness=updates&sort=discovered">India →</Link>
            <Link className="hover:underline" href="/dashboard/live-jobs?category=all&city=all&freshness=updates&sort=discovered">Worldwide →</Link>
          </div>
          <nav aria-label="Quick filters" className="my-4 flex flex-wrap gap-2">
            {QUICK_FILTERS.map((item) => {
              const active = quickActive(filters, item.patch);
              return (
                <Link
                  key={item.label}
                  href={quickHref(filters, item.patch)}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 rounded-full px-3 py-2 text-xs font-medium ${active ? "bg-primary text-on-primary" : "border border-rule bg-card text-muted hover:border-primary"}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <p className="text-xs text-muted">External search only. These links open another site. Grow Track does not import the listings, and an open link is not a completed integration.</p>
          <nav aria-label="External job search" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {externalSearches(filters).map((item) => (
              <a key={item.name} target="_blank" rel="noopener noreferrer" className="underline" href={item.href}>{item.name} ↗</a>
            ))}
          </nav>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {category === "it" ? <>
          <label className="min-w-0 text-sm text-ink">IT specialization
            <select name="itFamily" defaultValue={filters.itFamily} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
              <option value="">All IT roles</option>
              {IT_FAMILIES.map((family) => <option key={family.id} value={family.id}>{family.label}</option>)}
            </select>
          </label>
          <label className="min-w-0 text-sm text-ink">Career level
            <select name="itLevel" defaultValue={filters.itLevel} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
              <option value="">All levels</option>
              <option value="entry">Entry-level / graduate</option>
              <option value="internship">Internships / apprenticeships</option>
            </select>
          </label>
        </> : null}
        <label className="min-w-0 text-sm text-ink">Experience
          <select name="experience" defaultValue={filters.experience} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            {EXPERIENCE_BANDS.map((band) => <option key={band} value={band}>{band}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Freshness
          <select name="freshness" defaultValue={filters.freshness || "active"} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="active">Active</option>
            <option value="updates">Published or added in 24 hours</option>
            <option value="today">Published today (IST)</option>
            <option value="discovered">Newly discovered today (IST)</option>
            <option value="discovered24">First stored in the last 24 hours</option>
            <option value="discovered3d">First stored in the last 3 days</option>
            <option value="discovered7d">First stored in the last 7 days</option>
            <option value="24h">Published in the last 24 hours</option>
            <option value="3d">Published in the last 3 days</option>
            <option value="7d">Published in the last 7 days</option>
            <option value="14d">Published in the last 14 days</option>
            <option value="30d">Published in the last 30 days</option>
            <option value="older">Inactive / stale</option>
            <option value="any">All ages and states</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Sort
          <select name="sort" defaultValue={filters.sort || "published"} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="published">Recently published</option>
            <option value="discovered">Recently discovered</option>
            <option value="deadline">Closing soon</option>
            <option value="verified">Last verified</option>
            <option value="relevance">Best match</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Company
          <input name="company" defaultValue={filters.company} placeholder="Employer name" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="min-w-0 text-sm text-ink">Apply path
          <select name="direct" defaultValue={filters.direct} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any stored apply path</option>
            <option value="employer">Direct employer or ATS</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Source
          <select name="provider" defaultValue={filters.provider} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">All connected sources</option>
            {BOARD_PROVIDERS.map((source) => <option key={source.id} value={source.id}>{source.label}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Availability
          <select name="availability" defaultValue={filters.availability} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any checked state</option>
            <option value="confirmed">Confirmed open (checked in 7 days)</option>
            <option value="open">Open</option>
            <option value="closing_soon">Closing soon</option>
            <option value="closed">Closed</option>
            <option value="expired">Expired</option>
            <option value="unknown">Availability unknown</option>
            <option value="requires_manual">Needs review</option>
            <option value="removed">Removed</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Country
          <input name="country" defaultValue={filters.country} placeholder="e.g. Switzerland" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="min-w-0 text-sm text-ink">Research field
          <select name="field" defaultValue={filters.field} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            {RESEARCH_FIELD_TAGS.map((field) => <option key={field} value={field}>{field}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Funding
          <select name="funding" defaultValue={filters.funding} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            {FUNDING_TYPES.map((type) => <option key={type} value={type}>{fundingLabel(type)}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">India eligibility
          <select name="eligibility" defaultValue={filters.eligibility} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            <option value="stated_open">Source says open to India</option>
            <option value="stated_restricted">Source restricts India</option>
            <option value="unclear">Marked unclear</option>
            <option value="not_stated">Not stated</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Degree text
          <input name="degree" defaultValue={filters.degree} placeholder="e.g. undergraduate" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="min-w-0 text-sm text-ink">Duration
          <input name="duration" defaultValue={filters.duration} placeholder="e.g. weeks" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="min-w-0 text-sm text-ink">Stipend
          <select name="stipend" defaultValue={filters.stipend} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            <option value="stated">Amount stated</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Work arrangement
          <select name="arrangement" defaultValue={filters.arrangement} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-site</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Deadline
          <select name="deadline" defaultValue={filters.deadline} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-2 text-sm">
            <option value="">Any</option>
            <option value="14d">Within 14 days</option>
          </select>
        </label>
        <label className="min-w-0 text-sm text-ink">Starts in
          <input name="starts" defaultValue={filters.starts} placeholder="e.g. 2027" inputMode="numeric" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
          </div>
        </details>
      </form>
      <div className="mt-4 flex items-center justify-between">
        <h2 className="text-lg font-bold">{total.toLocaleString("en-IN")} {total === 1 ? "opportunity" : "opportunities"}</h2>
        {pages > 1 && <span className="text-sm text-muted">Page {page} of {pages}</span>}
      </div>
      {filters.freshness === "today" && <p className="mt-2 text-sm text-muted">Published today starts at midnight IST and uses the employer publication date. Jobs without a publication date are excluded. A role first stored today stays out of this count unless the employer date is today.{filters.availability === "confirmed" && " Only openings verified within 7 days are included."}</p>}
      {filters.freshness === "discovered" && <p className="mt-2 text-sm text-muted">Newly discovered today starts at midnight IST. It counts the first time Grow Track stored the role. Rediscovered or updated listings are not new.</p>}
      {(filters.freshness === "discovered24" || filters.freshness === "discovered3d" || filters.freshness === "discovered7d") && <p className="mt-2 text-sm text-muted">This window uses the first stored time. It does not reuse the employer publication date, and it does not count a listing that was already stored.</p>}
      {filters.freshness === "updates" && <p className="mt-2 text-sm text-muted">Published by employers or first added to Grow Track in the past 24 hours.</p>}
      {category === "for-you" && !forYouReady ? (
        <p className="mt-3 rounded-[10px] border border-rule bg-card px-4 py-4 text-sm text-muted">
          Add skills, research interests, or preferred roles on your profile. For you only uses details you choose to enter.
        </p>
      ) : null}
      <ul className={`mt-3 grid gap-3 sm:grid-cols-2 ${visible.length === 0 ? "hidden" : ""}`}>
        {visible.map((job) => (
          <li key={job.id} className="flex min-w-0 flex-col rounded-2xl border border-rule bg-card transition hover:border-primary/60 hover:shadow-md">
            <button
              type="button"
              onClick={() => setOpenId(job.id)}
              className="flex min-w-0 flex-1 flex-col gap-3 px-4 py-4 text-left"
            >
              <span>
                <span className="block text-base font-bold leading-snug text-ink">{job.title}</span>
                <span className="mt-1 block text-xs text-muted">
                  {job.company} · {job.city}{job.country ? ` · ${job.country}` : ""} · {job.experience_band}
                </span>
                <span className="mt-1 block text-[11px] text-muted">{sourceProvenance({ sourceAts: job.source_ats, verificationStatus: job.verification_status, organizationType: job.organization_type })}</span>
                <OpportunityFacts job={job} />
                {(reasons[job.id] ?? []).slice(0, 2).map((reason) => (
                  <span key={reason} className="mt-1 block text-xs text-muted">{reason}</span>
                ))}
              </span>
              <span className="mt-auto flex w-full flex-wrap items-center gap-x-3 text-left">
                <span className="block text-xs text-ink">
                  {platformLabel(job.source_portal)}
                </span>
                <span className="mt-1 block text-[11px] leading-4 text-muted">{timingFacts(job)}</span>
                <span className="mt-1 block"><HealthMark availability={job.availability_state} linkHealth={job.link_health} checkedAt={job.health_checked_at} evidence={job.health_evidence} deadline={job.application_deadline} listingStatus={job.listing_status} now={now} /></span>
              </span>
            </button>
            <Link href={`/dashboard/live-jobs/${job.id}`} className="flex shrink-0 items-center justify-between border-t border-rule px-4 py-3 text-sm font-medium text-primary">
              View job details <span aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
      {open ? (
        <div className="fixed inset-0 z-30 flex justify-end">
          <button type="button" aria-label="Close role" className="absolute inset-0 bg-ink/25" onClick={() => setOpenId(null)} />
          <aside className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-rule bg-card p-6">
            <p className="text-[13px] text-muted">
              {platformLabel(open.source_portal)} · {open.company_type}
            </p>
            <h2 className="mt-3 text-xl font-semibold leading-snug text-ink">{open.title}</h2>
            <p className="mt-3 text-sm text-muted">
              {open.company} · {open.city} · {open.experience_band}
            </p>
            <p className="mt-6 text-sm leading-6 text-ink">{open.description_snippet}</p>
            <p className="mt-4 font-mono text-xs text-muted">{timingLabel(open, now)}</p>
            <DetailFacts job={open} now={now} />
            {(reasons[open.id] ?? []).length > 0 ? (
              <ul className="mt-4 space-y-1 text-sm text-muted">
                {reasons[open.id].map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            ) : null}
            <div className="mt-8 flex flex-col gap-3">
              <TrackButtons
                jobId={open.id}
                applicationId={applicationIds[open.id] ?? null}
                status={tracked[open.id] ?? null}
                applyUrl={open.apply_url} availability={open.availability_state} listingStatus={open.listing_status}
                actionLabel={actionLabel(open.opportunity_type as OpportunityType)}
              />
              {category === "for-you" ? <DismissButton jobId={open.id} /> : null}
              <a
                href={open.apply_url}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-muted underline decoration-rule underline-offset-4 hover:text-ink"
              >
                View posting
              </a>
              <Link href={`/dashboard/ats-studio?job=${open.id}`} className="text-sm font-medium text-primary">
                Check my resume
              </Link>
            </div>
          </aside>
        </div>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-3">
        {page > 1 ? (
          <Link href={pageHref(filters, page - 1)} className="inline-flex h-8 items-center rounded-[9px] border border-rule bg-card px-3.5 text-sm font-medium text-ink hover:bg-surface">
            Previous
          </Link>
        ) : <span />}
        {page < pages ? (
          <Link href={pageHref(filters, page + 1)} className="inline-flex h-8 items-center rounded-[9px] border border-rule bg-card px-3.5 text-sm font-medium text-ink hover:bg-surface">
            Next
          </Link>
        ) : null}
      </div>
      {visible.length === 0 && (category !== "for-you" || forYouReady) ? (
        <EmptyResult category={category} filters={filters} />
      ) : null}
      <form action={importAction} className="mt-8 rounded-[10px] border border-rule bg-card p-4">
        <h2 className="text-base font-medium text-ink">Import an announcement</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          Paste an employer career page, Naukri or LinkedIn listing, or an announcement URL. Restricted pages are not fetched; paste the relevant text instead. This stays in your review queue and is not added to the public feed.
        </p>
        <label className="mt-4 block text-sm text-ink">Link
          <input name="source_url" type="url" placeholder="https://" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
        </label>
        <label className="mt-3 block text-sm text-ink">Announcement text
          <textarea name="pasted_text" rows={4} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm" />
        </label>
        <div className="mt-3">
          <Button type="submit" loading={importPending}>Save for review</Button>
        </div>
        {imported.message ? <p className="mt-3 text-sm text-ink" role="status">{imported.message}</p> : null}
        {imported.error ? <p className="mt-3 text-sm text-stale" role="alert">{imported.error}</p> : null}
      </form>
    </div>
  );
}

function OpportunityFacts({ job }: { job: Job }) {
  const research = job.opportunity_type !== "job";
  const funding = fundingLabel(job.compensation_type);
  const eligibility = job.eligibility_for_india === "stated_open"
    ? "India applicants accepted"
    : job.eligibility_for_india === "stated_restricted"
      ? "India applicants restricted"
      : research
        ? "Eligibility not stated"
        : null;
  const deadline = job.deadline_state === "rolling"
    ? "Rolling"
    : job.application_deadline
      ? `Deadline ${job.application_deadline.slice(0, 10)}`
      : job.listing_status === "closed"
        ? "Closed"
        : research
          ? "Deadline unknown"
          : null;
  const hiring =
    job.verification_status === "verified_source" &&
    job.listing_status === "open" &&
    !job.is_stale &&
    job.last_verified_at
      ? "Open on the source"
      : job.listing_status === "closed"
        ? "Closed"
        : job.listing_status === "unverified"
          ? "Needs verification"
          : null;
  const bits = [
    typeLabel(job.opportunity_type),
    job.research_fields[0] ?? null,
    job.education_level,
    eligibility,
    funding,
    job.duration_text,
    deadline,
    hiring,
  ].filter(Boolean);
  if (bits.length === 0) return null;
  return <span className="mt-1 block text-xs text-muted">{bits.join(" · ")}</span>;
}

function DetailFacts({ job, now }: { job: Job; now: number }) {
  return (
    <div className="mt-6 space-y-2 text-sm leading-6 text-muted">
      <p>Official source: {platformLabel(job.source_portal)}. {job.verification_status === "verified_source" ? "Fetched from that source." : "Not verified against an official feed."}</p>
      <p>{timingFacts(job)}</p>
      {job.last_verified_at ? <p>Last verified {timingLabel({ ...job, published_at: null, posted_at: job.last_verified_at }, now).replace("Source date ", "")}.</p> : <p>Last verification time is not recorded yet.</p>}
      {job.duration_text ? <p>Duration: {job.duration_text}</p> : null}
      {job.education_level ? <p>Education stated: {job.education_level}</p> : <p>Academic level is not stated.</p>}
      {fundingLabel(job.compensation_type) ? <p>{fundingLabel(job.compensation_type)}. {job.funding_details ?? "No further financial coverage is stated."}</p> : job.opportunity_type !== "job" ? <p>Funding not specified.</p> : null}
      {job.stipend_min != null ? <p>Stipend stated: {job.stipend_min} {job.compensation_currency ?? ""}</p> : null}
    </div>
  );
}

function DismissButton({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState(dismissOpportunity, initial);
  return (
    <form action={action}>
      <input type="hidden" name="job_id" value={jobId} />
      <Button type="submit" variant="ghost" size="sm" loading={pending}>Not relevant</Button>
      {state.error ? <p className="mt-1 text-[13px] text-stale">{state.error}</p> : null}
    </form>
  );
}

function typeLabel(type: string) {
  return type.replace(/_/g, " ");
}

function EmptyResult({ category, filters }: { category: string; filters: BoardFilters }) {
  const explained = explainEmptyResult(filters);
  return (
    <div className="mt-3 rounded-[10px] border border-rule bg-card px-4 py-8 text-sm leading-6 text-muted">
      <p>{emptyCopy(category)}</p>
      {explained.reasons.length > 0 ? (
        <ul className="mt-3 list-disc pl-5">
          {explained.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      ) : null}
      {explained.alternatives.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-3">
          {explained.alternatives.map((item) => (
            <Link key={item.label} className="font-medium text-primary underline" href={quickHref(filters, item.patch)}>{item.label}</Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function externalSearches(filters: BoardFilters) {
  const keywords = filters.q || "software engineer";
  const place = filters.city === "india" ? "India" : filters.city === "all" ? filters.country || "" : filters.city;
  const linkedin = new URLSearchParams({ keywords, location: place, f_TPR: "r86400" });
  const query = new URLSearchParams({ q: keywords, l: place });
  return [
    { name: "LinkedIn", href: `https://www.linkedin.com/jobs/search/?${linkedin}` },
    { name: "Naukri", href: `https://www.naukri.com/${encodeURIComponent(keywords.replace(/\s+/g, "-").toLowerCase())}-jobs${place ? `-in-${encodeURIComponent(place.toLowerCase())}` : ""}` },
    { name: "Indeed India", href: `https://in.indeed.com/jobs?${query}` },
    { name: "Internshala", href: `https://internshala.com/internships/keywords-${encodeURIComponent(keywords.replace(/\s+/g, "-").toLowerCase())}` },
    { name: "Unstop", href: `https://unstop.com/jobs?search=${encodeURIComponent(keywords)}` },
    { name: "Wellfound", href: `https://wellfound.com/jobs?q=${encodeURIComponent(keywords)}` },
    { name: "Remotive", href: "https://remotive.com/remote-jobs" },
    { name: "Arbeitnow", href: "https://www.arbeitnow.com/" },
    { name: "Adzuna", href: "https://www.adzuna.in/" },
    { name: "Jooble", href: "https://in.jooble.org/" },
  ];
}

function emptyCopy(category: string) {
  if (category === "international") {
    return "No stored opportunities name a country other than India for these filters. A remote role is not treated as available in India unless the listing says so.";
  }
  if (category === "research" || category === "fellowships" || category === "scholarships" || category === "summer" || category === "funded" || category === "partial" || category === "visiting" || category === "university") {
    return "No stored programs match these filters. Closed cycles stay out of Active. Choose Include older roles to see them. Grow Track does not invent a deadline or a funding amount.";
  }
  if (category === "hackathons") {
    return "No stored hackathons or competitions match these filters.";
  }
  if (category === "internships") {
    return "No stored internships match these filters.";
  }
  if (category === "remote") {
    return "No stored roles both say remote and say India.";
  }
  if (category === "startups") {
    return "No stored startup roles are currently marked active.";
  }
  return "No stored opportunities match these filters.";
}

function calendarDay(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed + 330 * 60_000).toISOString().slice(0, 10);
}

function timingFacts(job: Job) {
  const published = calendarDay(job.published_at);
  const stored = calendarDay(job.discovered_at || job.created_at);
  const verified = calendarDay(job.last_verified_at);
  return `Published ${published ?? "date not stated"} · First stored ${stored ?? "date not stated"} · Verified ${verified ?? "not recorded"}`;
}

function quickHref(filters: BoardFilters, patch: Partial<BoardFilters>) {
  const next: BoardFilters = { ...filters, ...patch };
  if (patch.category && patch.category !== filters.category) {
    next.itFamily = "";
    next.itLevel = "";
    if (!("paid" in patch)) next.paid = "";
    if (!("outside" in patch)) next.outside = "";
  }
  return pageHref(next, 1);
}

function quickActive(filters: BoardFilters, patch: Partial<BoardFilters>) {
  return Object.entries(patch).every(([key, value]) => {
    if (key === "city") {
      const category = patch.category || filters.category;
      const expected = value || defaultCityForCategory(category);
      const actual = filters.city || defaultCityForCategory(filters.category);
      return actual === expected;
    }
    return (filters[key as keyof BoardFilters] || "") === value;
  });
}

function pageHref(filters: BoardFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.city && filters.city !== defaultCityForCategory(filters.category)) params.set("city", filters.city);
  if (filters.experience) params.set("experience", filters.experience);
  if (filters.freshness && filters.freshness !== "active") params.set("freshness", filters.freshness);
  if (filters.category && filters.category !== "it") params.set("category", filters.category);
  if (filters.sort && filters.sort !== "published") params.set("sort", filters.sort);
  for (const key of ["country", "field", "funding", "eligibility", "degree", "duration", "stipend", "starts", "availability", "arrangement", "deadline", "itFamily", "itLevel", "provider", "paid", "outside", "verified", "company", "direct"] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/dashboard/live-jobs?${query}` : "/dashboard/live-jobs";
}
