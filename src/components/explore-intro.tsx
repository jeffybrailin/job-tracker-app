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
      <h1 className="text-[1.75rem] font-semibold leading-9 tracking-tight text-ink">{greeting}</h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        {storedToday > 0
          ? `${storedToday} on this page ${storedToday === 1 ? "was" : "were"} first stored by Grow Track in the last day. That is not the original publication date.`
          : "Publication dates stay on the source date. A role is not labeled new just because Grow Track stored it today."}
      </p>
    </header>
  );
}
