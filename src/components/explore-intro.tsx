"use client";

import { useSyncExternalStore } from "react";

function subscribe() {
  return () => {};
}

function readGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning.";
  if (hour < 17) return "Good afternoon.";
  return "Good evening.";
}

function serverGreeting() {
  return "Explore";
}

export function ExploreIntro({ storedToday }: { storedToday: number }) {
  const greeting = useSyncExternalStore(subscribe, readGreeting, serverGreeting);
  return (
    <header className="max-w-2xl">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">Opportunities</p>
      <h1 className="mt-2 font-display text-[1.85rem] leading-tight text-ink">{greeting}</h1>
      <p className="mt-2 text-[15px] leading-6 text-ink">Here are opportunities worth your attention.</p>
      <p className="mt-2 text-sm leading-6 text-muted">
        {storedToday > 0
          ? `${storedToday} on this page ${storedToday === 1 ? "was" : "were"} first stored by Grow Track in the last day. That is not the original publication date.`
          : "Publication dates stay on the source date. A role is not labeled new just because Grow Track stored it today."}
      </p>
    </header>
  );
}
