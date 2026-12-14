import Link from "next/link";
import { Suspense } from "react";
import { KanbanBoard } from "@/components/kanban-board";
import { LiveTicker } from "@/components/live-ticker";
import { loadDesk, loadJobs, requestTime, requireUser } from "@/lib/dashboard-data";
import { postedLabel } from "@/lib/jobs";

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening the ledger…</p>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const { user } = await requireUser();
  const [desk, jobs] = await Promise.all([loadDesk(user.id), loadJobs()]);
  const now = await requestTime();
  const drops = jobs.filter((job) => !job.is_stale).slice(0, 5);

  return (
    <div>
      <LiveTicker jobs={jobs} />
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6">
        <div>
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Overview</p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight sm:text-4xl tracking-tight">Your career, in motion.</h1>
        </div>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Active applications" value={String(desk.active)} detail="Saved through offer" />
          <Metric label="Interviews / assessments" value={String(desk.interviews)} detail="Waiting on you or them" />
          <Metric label="Fresh India roles" value={String(desk.fresh)} detail="Posted in the last 24 hours" />
          <Metric label="Avg ATS score" value={desk.avgAts === null ? "—" : String(desk.avgAts)} detail="Across saved tailoring runs" />
        </section>
        <section>
          <h2 className="mb-3 font-display text-3xl tracking-tight">Pipeline</h2>
          <KanbanBoard cards={desk.cards} />
        </section>
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="border border-rule bg-card">
            <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
              <h2 className="font-display text-2xl tracking-tight">Recently discovered jobs</h2>
              <Link href="/dashboard/live-jobs" className="text-sm underline decoration-rule underline-offset-4">
                View all in live feed
              </Link>
            </header>
            <ul className="divide-y divide-rule">
              {drops.map((job) => (
                <li key={job.id} className="px-4 py-3">
                  <p className="text-sm text-ink">
                    {job.title} <span className="text-muted">· {job.company}</span>
                  </p>
                  <p className="mt-1 font-mono text-[0.68rem] text-muted">
                    {job.city} · {postedLabel(job.posted_at, now)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <section className="border border-rule bg-card">
            <header className="flex items-baseline justify-between border-b border-rule px-4 py-3">
              <h2 className="font-display text-2xl tracking-tight">Recruitment updates</h2>
              <Link href="/dashboard/mail-agents" className="text-sm underline decoration-rule underline-offset-4">
                Open email tracking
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
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-rule bg-card px-5 py-5 shadow-sm transition-transform hover:-translate-y-0.5">
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className="mt-3 font-display text-4xl tracking-tight">{value}</p>
      <p className="mt-2 text-xs text-muted">{detail}</p>
    </div>
  );
}
