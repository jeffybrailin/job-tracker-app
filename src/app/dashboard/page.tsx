import Link from "next/link";
import { Suspense } from "react";
import { ApplicationReview } from "@/components/application-review";
import { AvailabilityNote } from "@/components/availability-note";
import { StatusBadge } from "@/components/ui/badge";
import { loadDesk, loadJobs, requestTime, requireUser } from "@/lib/dashboard-data";
import { postedLabel } from "@/lib/jobs";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading overview…</p>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const { user } = await requireUser();
  const [desk, jobs] = await Promise.all([loadDesk(user.id), loadJobs()]);
  const now = await requestTime();
  const drops = jobs.filter((job) => !job.is_stale).slice(0, 5);

  const attention = desk.cards.filter((card) => card.needsReview || card.needsHistoryReview);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
        <h1 className="text-[28px] font-semibold leading-8 text-ink">Overview</h1>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Active applications" value={String(desk.active)} detail="Saved through offer" />
          <Metric label="Interviews and assessments" value={String(desk.interviews)} detail="Waiting on you or the company" />
          <Metric label="Fresh India roles" value={String(desk.fresh)} detail="Posted in the last 24 hours" />
          <Metric label="Average match score" value={desk.avgAts === null ? "—" : String(desk.avgAts)} detail="From resume checks you have run" />
        </section>
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-ink">Needs a decision</h2>
            <Link href="/dashboard/tracker" className="text-sm text-primary">Applications</Link>
          </div>
          {attention.length === 0 ? (
            <p className="rounded-[10px] border border-rule bg-card px-4 py-4 text-sm text-muted">Nothing needs a status correction.</p>
          ) : (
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
        </section>
        <div className="grid gap-6 lg:grid-cols-2">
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
                  <p className="text-sm text-ink">
                    {job.title} <span className="text-muted">· {job.company}</span>
                  </p>
                  <p className="mt-1 text-[13px] text-muted">
                    {job.city} · {postedLabel(job.posted_at, now)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-xl border border-rule bg-card">
            <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
              <h2 className="text-lg font-semibold text-ink">Email tracking</h2>
              <Link href="/dashboard/mail-agents" className="text-sm text-primary underline decoration-primary/30 underline-offset-4">
                Open
              </Link>
            </header>
            <ul className="divide-y divide-rule">
              {desk.mail.length === 0 ? (
                <li className="px-4 py-4 text-sm text-muted">No parsed mail yet.</li>
              ) : (
                desk.mail.slice(0, 5).map((row) => (
                  <li key={row.id} className="px-4 py-3">
                    <p className="text-sm text-ink">
                      {row.company} <span className="text-muted">· {row.stage}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted">{row.action || row.subject}</p>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-rule bg-card px-4 py-4">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-2 text-[22px] font-semibold leading-none text-ink">{value}</p>
      <p className="mt-2 text-[13px] text-muted">{detail}</p>
    </div>
  );
}
