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
    loadDesk(user.id),
    loadJobs(),
    loadProfile(user.id),
    loadHomeQueues(user.id, now),
    loadCareerActivity(user.id),
    loadVerifiedArrivals(),
  ]);
  const student = profile?.student_profile_json ?? null;
  const guided = student ? profileHasPreferences(student) : false;
  const showSetup = !student || (student.onboardingStatus === "" && !guided);
  const drops = jobs.filter((job) => !job.is_stale).slice(0, 5);
  const recommended = guided && student
    ? (await searchJobs({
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
        <h1 className="text-[1.75rem] font-semibold leading-9 tracking-tight text-ink">Overview</h1>
        {desk.active > 0 ? <p className="text-sm text-muted">{desk.active} applications in your tracker.</p> : null}
        <section>
          {arrivals ? <p className="mb-3 text-sm text-muted">Verified-open roles first stored in the last 24 hours: {arrivals.all}. Of those, {arrivals.india} have country India. This count is not the catalog total.</p> : null}
          <h2 className="mb-3 text-lg font-semibold text-ink">This week</h2>
          <ul className="grid grid-cols-7 gap-2" aria-label="Application updates over seven days">
            {week.map((bucket) => (
              <li key={bucket.start} className="text-center">
                <div className="flex h-16 items-end rounded-md bg-surface">
                  <div className="w-full rounded-md bg-primary/80" style={{ height: `${Math.max(bucket.count === 0 ? 0 : 8, (bucket.count / weekMax) * 100)}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-muted">{bucket.count}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">
            {conversion
              ? `Interview conversion is ${conversion.percent}% from ${conversion.considered} applications that reached Applied or later.`
              : "Interview conversion is not calculated until an application is Applied."}
            {` ${outcomes.saved} saved. ${outcomes.offer} offers. ${outcomes.rejected} rejections.`}
          </p>
          <p className="mt-1 text-sm text-muted">
            {skills.profile} skills on your profile. {skills.shared} of them also appear on the stored resume. No earlier skill snapshot is stored, so a trend is not shown.
          </p>
          <p className="mt-1 text-sm text-muted">
            <Link href="/dashboard/alerts" className="text-primary">Job alerts</Link> stay in the app until you save a rule. Email digests are not sent.
          </p>
        </section>
        {showSetup ? (
          <p className="text-sm text-ink">
            Tell Grow Track what you are looking for. <Link href="/dashboard/onboarding" className="text-primary">Set up preferences</Link>
          </p>
        ) : null}
        {recommended.length > 0 ? (
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-lg font-semibold text-ink">Recommended for you</h2>
              <Link href="/dashboard/live-jobs?category=for-you" className="text-sm text-primary">Explore</Link>
            </div>
            <ul className="divide-y divide-rule border border-rule bg-card">
              {recommended.map(({ job, score }) => (
                <li key={job.id} className="px-4 py-3">
                  <Link href={`/dashboard/live-jobs/${job.id}`} className="text-[15px] font-medium text-ink">{job.title}</Link>
                  <p className="text-[13px] text-muted">{job.company} · {score.percent}% overlap · {score.reasons[0]}</p>
                  <ul className="mt-1 space-y-0.5 text-[12px] text-muted">
                    {score.calculation.map((line) => <li key={line.label}>{line.label}: {line.matched}% of its {line.weight}-point share. {line.detail}</li>)}
                  </ul>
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
            <ul className="divide-y divide-rule border border-rule bg-card">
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
            <ul className="divide-y divide-rule border border-rule bg-card">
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
            <ul className="divide-y divide-rule border border-rule bg-card">
              {dueReminders.map((row) => (
                <li key={row.id} className="px-4 py-3 text-sm">{row.title} · <time dateTime={new Date(row.due).toISOString()}>{new Intl.DateTimeFormat("en-IN", { timeZone: row.timezone ?? "UTC", dateStyle: "medium", timeStyle: "short" }).format(row.due)}</time> · {row.timezone ?? "UTC"}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {deadlines.length > 0 ? (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-ink">Upcoming deadlines</h2>
            <ul className="divide-y divide-rule border border-rule bg-card">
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
        <div className={desk.mail.length > 0 ? "grid gap-6 lg:grid-cols-2" : "flex flex-col gap-6"}>
          <section className="rounded-xl border border-rule bg-card">
            <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
              <h2 className="text-lg font-semibold text-ink">Recent jobs</h2>
              <Link href="/dashboard/live-jobs" className="text-sm text-primary underline decoration-primary/30 underline-offset-4">
                Explore
              </Link>
            </header>
            <ul className="divide-y divide-rule">
              {drops.map((job) => (
                <li key={job.id} className="px-4 py-3">
                  <p className="text-base font-semibold text-ink">
                    {job.title} <span className="font-normal text-muted">· {job.company}</span>
                  </p>
                  <p className="mt-1 text-[13px] text-muted">
                    {job.city} · {postedLabel(job.posted_at, now)}
                  </p>
                </li>
              ))}
            </ul>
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
        </div>
    </div>
  );
}


