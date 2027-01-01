"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MailCheck, Mail } from "lucide-react";
import { GmailConnection } from "@/components/gmail-connection";
import type { MailRow } from "@/lib/dashboard-data";

type BackgroundSync = { status: "active" | "paused"; lastSuccess: string | null } | null;

export function MailConsole({
  events, gmailConfigured, now, background,
}: {
  events: MailRow[];
  gmailConfigured: boolean;
  now: number;
  background: BackgroundSync;
}) {
  const router = useRouter();
  // Background Apps Script can write updates without this tab. Refresh this
  // small read-only view without asking the user to reload or import anything.
  useEffect(() => {
    if (background?.status !== "active") return;
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [router, background?.status]);

  const linked = new Set(events.map(event => event.applicationId).filter((id): id is string => Boolean(id)));
  const deadlines = events.filter(event => event.deadline && new Date(event.deadline).getTime() >= now);
  const review = events.filter(event => !event.applicationId || event.confidence < 80);

  return (
    <div className="space-y-5">
      <GmailConnection configuredHint={gmailConfigured} />
      {background && <section aria-label="Background synchronization" className="flex flex-wrap items-center gap-3 rounded-[10px] border border-rule bg-card px-4 py-3">
        <MailCheck className="size-5 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">Background sync {background.status === "paused" ? "paused" : background.lastSuccess ? "configured" : "awaiting first sync"}</p>
          <p className="mt-1 text-xs text-muted">{background.lastSuccess ? "Last Apps Script sync: " + new Date(background.lastSuccess).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"}) + " IST" : "No successful background sync recorded yet."}</p>
        </div>
        <Link href="/dashboard/settings" className="text-sm font-medium text-primary">Manage</Link>
      </section>}
      <section aria-label="Recent recruitment activity" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Recent updates" value={String(events.length)} />
        <Stat label="Applications linked" value={String(linked.size)} />
        <Stat label="Upcoming deadlines" value={String(deadlines.length)} />
        <Stat label="Needs review" value={String(review.length)} />
      </section>
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-ink">Recruitment updates</h2>
          {review.length > 0 && <Link href="/dashboard/settings" className="text-sm font-medium text-primary">Review uncertain matches →</Link>}
        </div>
        {events.length === 0 ? (
          <div className="flex items-start gap-3 py-8">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface"><Mail className="size-5 text-muted" aria-hidden /></span>
            <div><p className="text-sm font-medium text-ink">No recruitment updates yet</p>
              <p className="mt-1 text-sm text-muted">New application receipts, assessments and interviews will appear here automatically after Gmail connects.</p></div>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-rule">
            {events.map(event => {
              const uncertain = !event.applicationId || event.confidence < 80;
              return (
                <li key={event.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-sm font-medium text-ink">{event.company || "Unknown company"}{event.role ? " · " + event.role : ""}</p>
                    <p className="mt-1 text-sm text-muted">{event.action || event.subject}</p>
                  </div>
                  <div className="shrink-0 text-[13px] text-muted sm:text-right">
                    <p>{uncertain ? "Needs review" : event.stage}</p>
                    {event.deadline ? <p>{event.fromGmail ? "Mail time" : "Due"} · {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(event.deadline))} IST</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] border border-rule bg-card px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold text-ink">{value}</p>
    </div>
  );
}
