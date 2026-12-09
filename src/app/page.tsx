import { Suspense } from "react";
import { SignInPanel } from "@/components/sign-in-panel";
import { SiteHeader } from "@/components/site-header";

const points = [
  {
    index: "01",
    title: "Zero ghost jobs",
    body: "Listings carry a posted date and a stale flag, so closed roles leave the working set.",
  },
  {
    index: "02",
    title: "Proof of work",
    body: "GitHub, LinkedIn, LeetCode, and a portfolio live on one profile under your name.",
  },
  {
    index: "03",
    title: "A tracker that stays current",
    body: "Saved, applied, assessment, interview, offer, rejected. One card per role, updated as it moves.",
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <SiteHeader />
      <div className="mx-auto grid w-full max-w-5xl flex-1 gap-14 px-6 py-14 sm:py-20 lg:grid-cols-12 lg:gap-16">
        <section className="lg:col-span-7">
          <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">
            For the long search
          </p>
          <h1 className="mt-5 font-display text-5xl leading-[0.98] tracking-tight text-ink sm:text-6xl">
            The search, kept to what is still real.
          </h1>
          <p className="mt-6 max-w-md text-lg leading-8 text-muted">
            Job Tracker is a private folio for a proof-of-work profile and the
            applications that follow it. Sign in to write your name, headline,
            and links.
          </p>
          <ol className="mt-12 border-t border-rule">
            {points.map((point) => (
              <li key={point.index} className="border-b border-rule py-5">
                <div className="flex items-baseline justify-between gap-6">
                  <h2 className="font-display text-2xl tracking-tight text-ink">
                    {point.title}
                  </h2>
                  <span className="font-mono text-xs text-muted">{point.index}</span>
                </div>
                <p className="mt-2 max-w-md text-sm leading-6 text-muted">
                  {point.body}
                </p>
              </li>
            ))}
          </ol>
        </section>
        <div className="lg:col-span-5">
          <Suspense fallback={<AuthFallback />}>
            <SignInPanel />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

function AuthFallback() {
  return (
    <div className="border border-rule bg-card p-8">
      <p className="text-sm text-muted">Loading sign in…</p>
    </div>
  );
}
