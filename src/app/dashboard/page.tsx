import { MailReminders } from "@/components/mail-reminders";
import { Contours } from "@/components/contours";
import { ArrowUpRight, ArrowRight, Bell, BriefcaseBusiness, ChevronRight, FileCheck2, GraduationCap, MapPin, Rocket, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ApplicationReview } from "@/components/application-review";
import { AvailabilityNote } from "@/components/availability-note";
import { StatusBadge } from "@/components/ui/badge";
import { interviewConversion, outcomeCounts, skillOverlap, weeklyActivity } from "@/lib/career-platform";
import { loadCareerActivity, loadDesk, loadHomeQueues, loadJobs, loadProfile, loadVerifiedArrivals, requestTime, requireUser, searchJobs } from "@/lib/dashboard-data";
import { openRemindersDue } from "@/lib/home-queues";
import { postedLabel } from "@/lib/jobs";
import { jobToFacts, profileHasPreferences, scoreOpportunity } from "@/lib/opportunity";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading overview…</p>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const { user } = await requireUser();
  const now = await requestTime();
  const [desk, jobs, profile, queues, activity, arrivals] = await Promise.all([
    loadDesk(user.id, true),
    loadJobs(),
    loadProfile(user.id),
    loadHomeQueues(user.id, now),
    loadCareerActivity(user.id),
    loadVerifiedArrivals(),
  ]);
  const student = profile?.student_profile_json ?? null;
  const guided = student ? profileHasPreferences(student) : false;
  const showSetup = !student || (student.onboardingStatus === "" && !guided);
  const drops = jobs.filter((job) => !job.is_stale && !["closed", "expired", "removed"].includes(job.listing_status) && !["closed", "expired", "removed"].includes(job.availability_state ?? "")).slice(0, 5);
  const recommended = guided && student
    ? (await searchJobs({ skipCount: true,
        q: student.skills.slice(0, 3).join(" or ") || student.preferredRoles[0] || student.lookingFor[0] || "",
        category: "for-you",
        city: "all",
        page: 1,
        pageSize: 8,
        freshness: "active",
      })).jobs
        .map((job) => ({ job, score: scoreOpportunity(student, jobToFacts(job), now) }))
        .filter((item) => !item.score.excluded && !item.score.blocked && item.score.percent !== null)
        .sort((left, right) => (right.score.percent ?? 0) - (left.score.percent ?? 0))
        .slice(0, 4)
    : [];
  const deadlines = desk.mail.filter((row) => {
    if (row.fromGmail) return false;
    const due = row.deadline ? Date.parse(row.deadline) : Number.NaN;
    return !Number.isNaN(due) && due >= now;
  }).slice(0, 4);

  const attention = desk.cards.filter((card) => card.needsReview || card.needsHistoryReview);
  const dueReminders = openRemindersDue(student?.reminders ?? [], now);
  const week = weeklyActivity(activity.events, now);
  const weekMax = Math.max(1, ...week.map((bucket) => bucket.count));
  const conversion = interviewConversion(activity.statuses);
  const outcomes = outcomeCounts(activity.statuses);
  const skills = skillOverlap(student?.skills ?? [], profile?.parsed_resume_json.skills ?? []);

  const shortcuts = [
    { href: "/dashboard/internships", title: "Internships", hint: "Research & industry", icon: GraduationCap },
    { href: "/dashboard/startups", title: "Startups", hint: "See who’s hiring", icon: Rocket },
    { href: "/dashboard/ats-studio", title: "Resume Studio", hint: "Match a job", icon: FileCheck2 },
    { href: "/dashboard/tracker", title: "Applications", hint: desk.active ? `${desk.active} in your tracker` : "Track progress", icon: BriefcaseBusiness },
  ];
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
      <h1 className="sr-only">Overview</h1>
      <div className="flex flex-col gap-4 lg:flex-row">
      <section className="search-panel min-w-0 flex-1">
        <Contours />
        <h2 className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">Find your next role</h2>
        <p className="mt-2 text-sm text-muted sm:max-w-[58%]">
          {arrivals?.all ? `${arrivals.all.toLocaleString("en-IN")} verified openings added in 24 hours · ${arrivals.india} in India` : "Explore jobs and internships in India and beyond."}
        </p>
        <form action="/dashboard/live-jobs" className="mt-5 flex items-center gap-2 rounded-xl border border-rule bg-paper p-1.5 pl-4 text-ink focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 sm:max-w-[64%]">
          <Search size={19} aria-hidden className="shrink-0 text-muted" />
          <input type="hidden" name="category" value="all" />
          <input type="hidden" name="city" value="all" />
          <input name="q" aria-label="Job title, skill or company" placeholder="Job title, skill or company" className="min-w-0 flex-1 text-sm" />
          <button className="flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary transition hover:brightness-110 sm:px-5" aria-label="Search jobs">
            <span className="hidden sm:inline">Search</span><ArrowRight size={18} aria-hidden />
          </button>
        </form>
        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-2 text-xs sm:gap-x-5 sm:text-[13px] font-medium text-primary">
          <Link className="hover:underline" href="/dashboard/live-jobs?category=remote&city=all">Remote jobs <ArrowUpRight className="inline" size={14} aria-hidden /></Link>
          <Link className="hover:underline" href="/dashboard/live-jobs?category=all&experience=Fresher%20%2F%200-1%20yr">Fresher jobs <ArrowUpRight className="inline" size={14} aria-hidden /></Link>
          <Link className="hover:underline" href="/dashboard/live-jobs?category=research&city=all">Research <ArrowUpRight className="inline" size={14} aria-hidden /></Link>
        </div>
      </section>
      <MailReminders />
      </div>
      <nav aria-label="Career shortcuts" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-rule bg-rule md:grid-cols-4">
        {shortcuts.map(({ href, title, hint, icon: Icon }) => (
          <Link key={href} href={href} className="group flex min-w-0 flex-col gap-2 bg-card p-4 transition-colors hover:bg-primary-soft focus-visible:-outline-offset-2 xl:flex-row xl:items-center xl:gap-3 xl:px-5">
            <Icon aria-hidden className="shrink-0 text-primary" size={21} strokeWidth={1.7} />
            <span className="text-sm font-semibold group-hover:text-primary">{title}<span className="mt-0.5 block text-xs font-normal text-muted">{hint}</span></span>
          </Link>
        ))}
      </nav>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(250px,32%)]">
        <div className="min-w-0 space-y-5">
        {recommended.length > 0 ? (
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-lg font-semibold text-ink">Recommended for you</h2>
              <Link href="/dashboard/live-jobs?category=for-you" className="text-sm text-primary">Explore</Link>
            </div>
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-card">
              {recommended.map(({ job, score }) => (
                <li key={job.id} className="px-4 py-3">
                  <Link href={`/dashboard/live-jobs/${job.id}`} className="text-[15px] font-medium text-ink">{job.title}</Link>
                  <p className="text-[13px] text-muted">{job.company} · {score.percent}% overlap · {score.reasons[0]}</p>
                  <details className="mt-2 text-xs text-muted"><summary className="cursor-pointer font-medium text-primary">How this matches</summary><ul className="mt-1 space-y-1">
                    {score.calculation.map((line) => <li key={line.label}>{line.label}: {line.matched}% of its {line.weight}-point share. {line.detail}</li>)}
                  </ul></details>
                  {score.missing.length > 0 ? <p className="text-[12px] text-muted">Missing stated skills: {score.missing.join(", ")}.</p> : null}
                  {score.reasons.filter((reason) => reason.startsWith("Eligibility")).map((reason) => <p key={reason} className="text-[12px] text-stale">{reason}</p>)}
                  <p className="text-[12px] text-muted">{job.application_deadline ? `Deadline ${job.application_deadline.slice(0, 10)}.` : "No deadline is stored."}</p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">The overlap uses your stated preferences. It is not a probability of being hired.</p>
          </section>
        ) : null}
        {queues.closing.length > 0 ? (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-ink">Saved roles closing soon</h2>
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-card">
              {queues.closing.map((row) => (
                <li key={row.applicationId} className="px-4 py-3">
                  <Link href={`/dashboard/live-jobs/${row.jobId}`} className="text-[15px] font-medium text-ink">{row.title}</Link>
                  <p className="text-[13px] text-muted">{row.company} · deadline {row.deadline.slice(0, 10)} · still Saved</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {queues.followed.length > 0 ? (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-ink">Followed organizations</h2>
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-card">
              {queues.followed.map((row) => (
                <li key={row.id} className="px-4 py-3">
                  <Link href={row.href} className="text-[15px] font-medium text-ink">{row.title}</Link>
                  <p className="text-[13px] text-muted">{row.company ? `${row.company} · ` : ""}{row.detail}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {dueReminders.length > 0 ? (
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-lg font-semibold text-ink">Reminders</h2>
              <Link href="/dashboard/settings" className="text-sm text-primary">Settings</Link>
            </div>
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-card">
              {dueReminders.map((row) => (
                <li key={row.id} className="px-4 py-3 text-sm">{row.title} · <time dateTime={new Date(row.due).toISOString()}>{new Intl.DateTimeFormat("en-IN", { timeZone: row.timezone ?? "UTC", dateStyle: "medium", timeStyle: "short" }).format(row.due)}</time> · {row.timezone ?? "UTC"}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {deadlines.length > 0 ? (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-ink">Upcoming deadlines</h2>
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-card">
              {deadlines.map((row) => (
                <li key={row.id} className="px-4 py-3 text-sm">{row.company} · {row.role} · {row.deadline?.slice(0, 10)}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {attention.length > 0 ? <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-ink">Needs a decision</h2>
            <Link href="/dashboard/tracker" className="text-sm text-primary">Applications</Link>
          </div>
          {(
            <ul className="divide-y divide-rule rounded-[10px] border border-rule bg-card">
              {attention.map((card) => (
                <li key={card.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[15px] font-medium">{card.title}</p>
                      <p className="text-[13px] text-muted">{card.company}</p>
                    </div>
                    <StatusBadge status={card.status} />
                  </div>
                  {card.needsReview ? <ApplicationReview applicationId={card.id} applyUrl={card.applyUrl} /> : null}
                  {card.needsHistoryReview ? <ApplicationReview applicationId={card.id} applyUrl={card.applyUrl} variant="history" /> : null}
                  <AvailabilityNote availability={card.availability} listingStatus={card.listingStatus} status={card.status} />
                </li>
              ))}
            </ul>
          )}
        </section> : null}
          <section className="overflow-hidden rounded-xl border border-rule bg-card">
            <header className="flex items-center justify-between gap-2 px-4 py-4 sm:px-5">
              <h2 className="text-lg font-semibold tracking-tight">Recent jobs</h2>
              <Link href="/dashboard/live-jobs?category=all&city=all" className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">View all <ArrowRight size={15} /></Link>
            </header>
            <ul>
              {drops.map((job) => (
                <li key={job.id}>
                  <Link href={`/dashboard/live-jobs/${job.id}`} className="group flex items-center gap-3 border-t border-rule/60 px-4 py-4 hover:bg-primary-soft sm:px-5">
                    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface text-sm font-medium text-muted">{job.company.slice(0,2).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold group-hover:text-primary">{job.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">{job.company}
                        {job.city && <span className="inline-flex items-center gap-1"><MapPin aria-hidden size={13} />{job.city}</span>}
                        <span>· {postedLabel(job.posted_at, now)}</span>
                      </span>
                    </span>
                    <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
            {!drops.length && <p className="px-5 pb-5 text-sm text-muted">No recent roles here yet. Try browsing all jobs.</p>}
          </section>
        </div>
        <aside className="min-w-0 space-y-4">
          {showSetup && <section className="rounded-xl border border-rule bg-card p-5">
            <SlidersHorizontal className="text-primary" aria-hidden size={22} />
            <h2 className="mt-3 text-lg font-semibold tracking-tight">Personalize your jobs</h2>
            <p className="mt-1 text-sm text-muted">Choose your skills and preferred roles to get recommendations.</p>
            <Link href="/dashboard/onboarding" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary hover:brightness-110">Set preferences <ArrowRight size={16} /></Link>
          </section>}
          <section className="rounded-xl border border-rule bg-card p-5">
            <h2 className="text-lg font-semibold tracking-tight">My activity</h2>
            <dl className="my-3 space-y-2 text-sm">
              {([["Saved jobs", outcomes.saved], ["Offers", outcomes.offer], ["Rejections", outcomes.rejected]] as const).map(([label,count]) =>
                <div key={label} className="flex items-center justify-between"><dt className="text-muted">{label}</dt><dd className="font-semibold">{count}</dd></div>)}
            </dl>
            {week.some(day => day.count) && <>
              <p className="border-t border-rule pt-3 text-sm font-medium">Updates this week</p>
              <ul className="mt-3 grid grid-cols-7 gap-2" aria-label="Application updates over seven days">
                {week.map(bucket => <li key={bucket.start} className="text-center text-xs text-muted">
                  {bucket.count}
                  <div className="my-1 flex h-12 items-end rounded bg-surface"><div className="w-full rounded bg-primary" style={{height: `${bucket.count * 100 / weekMax}%`}} /></div>
                  {new Date(bucket.start).toLocaleDateString("en-US", {weekday:"narrow", timeZone:"UTC"})}
                </li>)}
              </ul>
            </>}
            {conversion && <p className="mt-3 text-sm text-muted">{conversion.percent}% interview conversion from {conversion.considered} applications.</p>}
            {skills.profile > 0 && <p className="mt-3 text-sm text-muted">{skills.shared} of {skills.profile} profile skills appear on your resume.</p>}
            <Link className="mt-4 flex items-center gap-2 border-t border-rule pt-4 text-sm font-medium text-primary hover:underline" href="/dashboard/alerts"><Bell size={16}/>Manage job alerts</Link>
          </section>
          {desk.mail.length > 0 ? <section className="rounded-xl border border-rule bg-card">
            <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
              <h2 className="text-lg font-semibold text-ink">Email tracking</h2>
              <Link href="/dashboard/mail-agents" className="text-sm text-primary underline decoration-primary/30 underline-offset-4">
                Open
              </Link>
            </header>
            <ul className="divide-y divide-rule">
              {desk.mail.slice(0, 5).map((row) => (
                <li key={row.id} className="px-4 py-3">
                  <p className="text-sm text-ink">
                    {row.company} <span className="text-muted">· {row.stage}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">{row.action || row.subject}</p>
                </li>
              ))}
            </ul>
          </section> : null}
        </aside>
      </div>
    </div>
  );
}
