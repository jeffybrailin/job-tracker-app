"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import Link from "next/link";
import type { mailReminders } from "@/lib/mail/rounds";

const zone = { timeZone: "Asia/Kolkata" };
const day = new Intl.DateTimeFormat("en-IN", { ...zone, day: "numeric", month: "short", year: "numeric" });
const clock = new Intl.DateTimeFormat("en-IN", { ...zone, hour: "numeric", minute: "2-digit", hour12: true });

function timing(due: number, now: number) {
  const label = day.format(due) === day.format(now) ? "Today" :
    day.format(due) === day.format(now + 86400000) ? "Tomorrow" : day.format(due);
  return label + " · " + clock.format(due) + " IST" + (due <= now ? " · Time reached" : "");
}

function countdown(due: number, now: number) {
  const left = due - now;
  if (left <= 0) return "Time reached";
  const minutes = Math.floor(left / 60000);
  if (minutes < 1) return "Under 1 minute";
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return hours + "h " + rest + "m";
  return Math.floor(hours / 24) + "d";
}

function reminderBadge(due: number, now: number) {
  const left = due - now;
  if (left <= 0) return null;
  if (left <= 15 * 60000) return "15 minutes";
  if (left <= 60 * 60000) return "1 hour";
  if (left <= 24 * 3600000) return "24 hours";
  return null;
}

export function MailReminders({mode="overview"}:{mode?:"overview"|"settings"}) {
  const [state, setState] = useState<{ items: ReturnType<typeof mailReminders>; now: number }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function update() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const res = await fetch("/api/mail-reminders", { cache: "no-store", signal: controller.signal });
        if (res.status === 401) setState(undefined);
        if (!res.ok) throw new Error();
        const items = await res.json();
        if (!controller.signal.aborted) {
          setState({ items, now: Date.now() });
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        pending = false;
      }
    }
    void update();
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("gt-gmail-sync",update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("gt-gmail-sync",update);
    };
  }, []);

  const items=(state?.items??[]).filter(item=>mode!=="settings"||item.kind!=="applied");
  const reviewCount=items.filter(item=>item.review).length;
  return (
    <aside aria-label={mode==="settings"?"Gmail reminders":"Recruitment updates"} className={mode==="settings"?"min-w-0 rounded-xl border border-rule bg-card p-4":"order-first min-w-0 rounded-xl border border-primary/30 bg-card p-4 lg:order-last lg:w-80 lg:shrink-0"}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <BellRing size={17} className="text-primary" aria-hidden /> {mode==="settings"?"Automatic from Gmail":"Recruitment updates"}
        {state&&<span className="ml-auto text-xs text-primary">{items.length}</span>}
      </h2>
      {mode==="settings"&&<p className="mt-2 text-sm text-muted">Recruiter and campus placement assessment/interview emails create reminders automatically. No manual entry needed. Times in IST; uncertain invitations stay visible for review.</p>}
      {mode==="overview"&&<p className="mt-2 text-sm text-muted">Gmail receipts and upcoming events. Only dated entries have a schedule.</p>}
      {!state&&!failed&&<p role="status" className="mt-3 text-sm text-muted">Checking recruitment reminders…</p>}
      {failed&&<p role="status" className="mt-2 text-sm text-muted">Couldn’t refresh. Check Gmail for changes.</p>}
      {state&&!items.length&&!failed&&<p className="mt-3 text-sm text-muted">{mode==="overview"?"No recruitment updates yet.":"No upcoming assessment or interview emails detected yet. Once Gmail syncs, new schedules appear here."}</p>}
      {reviewCount>0&&<Link prefetch={false} href="/dashboard/settings#background-tracking" className="mt-2 inline-block text-xs font-medium text-primary underline">Review {reviewCount} uncertain {reviewCount===1?"item":"items"}</Link>}
      <ul aria-live="polite" className={mode==="settings"?"mt-2 divide-y divide-rule":"mt-2 max-h-56 divide-y divide-rule overflow-y-auto"}>
        {items.map(item=>(
          <li key={item.id} className="py-3 text-sm [overflow-wrap:anywhere]">
            <p className="font-semibold text-ink">{item.company}</p>
            <p className="text-muted">{item.title}</p>
            {item.due!==null&&state&&<div className="mt-1 flex flex-wrap items-center gap-2">
              <time className="font-semibold text-primary" dateTime={new Date(item.due).toISOString()}>{timing(item.due,state.now)}</time>
              <span className="text-xs font-medium text-ink">{countdown(item.due,state.now)}</span>
              {reminderBadge(item.due,state.now)&&<span className="rounded bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">{reminderBadge(item.due,state.now)}</span>}
            </div>}
            {item.due===null&&item.scheduledDate&&!item.changed&&<p className="mt-1 text-sm font-medium text-ink">{day.format(new Date(item.scheduledDate+"T12:00:00+05:30"))} · time not confirmed</p>}
            {item.assumedIst&&<p className="text-xs text-muted">IST inferred from Indian campus mail; verify original.</p>}
            {(item.changed||item.checkTime)&&<p className="text-xs text-muted">{item.changed?"Schedule changed. Previous time removed.":"Check Gmail for the latest time"}</p>}
            {item.link&&<a className="mt-1 block text-xs font-medium text-primary underline" href={item.link} rel="noopener noreferrer" target="_blank">Open {linkHost(item.link)}</a>}
            {item.review&&<Link prefetch={false} className="block text-xs font-medium text-primary underline" href="/dashboard/settings#background-tracking">Review match</Link>}
          </li>
        ))}
      </ul>
      <Link prefetch={false} href="/dashboard/mail-agents" className="mt-2 block text-xs font-semibold text-primary">View email tracking →</Link>
    </aside>
  );
}

function linkHost(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return "link";
  }
}
