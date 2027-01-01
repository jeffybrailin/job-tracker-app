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

export function MailReminders() {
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
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const items = state?.items ?? [];
  if (!items.length && !failed) return null;
  return (
    <aside aria-label="Gmail reminders" className="order-first min-w-0 rounded-xl border border-primary/30 bg-card p-4 lg:order-last lg:w-80 lg:shrink-0">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <BellRing size={17} className="text-primary" aria-hidden /> Gmail reminders
        <span className="ml-auto text-xs text-primary">{items.length}</span>
      </h2>
      {failed && <p role="status" className="mt-2 text-sm text-muted">Couldn’t refresh. Check Gmail for changes.</p>}
      <ul aria-live="polite" className="mt-2 max-h-56 divide-y divide-rule overflow-y-auto">
        {items.map(item => (
          <li key={item.id} className="py-2 text-sm [overflow-wrap:anywhere]">
            <p className="font-semibold text-ink">{item.company}</p>
            <p className="text-muted">{item.title}</p>
            {item.due !== null && state && <time className="font-semibold text-primary" dateTime={new Date(item.due).toISOString()}>{timing(item.due, state.now)}</time>}
            {(item.changed || item.checkTime) && <p className="text-xs text-muted">Check Gmail for the latest time</p>}
            {item.review && <Link className="block text-xs font-medium text-primary underline" href="/dashboard/settings">Review match</Link>}
          </li>
        ))}
      </ul>
      <Link href="/dashboard/mail-agents" className="mt-2 block text-xs font-semibold text-primary">View email tracking →</Link>
    </aside>
  );
}
