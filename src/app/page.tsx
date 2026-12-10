import { Suspense } from "react";
import { LandingPreview } from "@/components/landing-preview";
import { SignInPanel } from "@/components/sign-in-panel";

export default function HomePage() {
  return (
    <main className="grid min-h-full flex-1 lg:grid-cols-2">
      <section className="border-b border-rule px-6 py-12 sm:px-10 lg:border-b-0 lg:border-r lg:px-14 lg:py-16">
        <p className="font-display text-3xl tracking-tight text-ink">Grow Track</p>
        <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
          Grow Track — Verified Career Ledger & Proof-of-Work Command Center
        </p>
        <h1 className="mt-10 max-w-xl font-display text-5xl leading-[0.98] tracking-tight text-ink sm:text-6xl">
          Stop applying to ghost jobs. Track every application automatically.
        </h1>
        <p className="mt-6 max-w-md text-sm leading-6 text-muted">
          India career boards, a three-agent mail reader, and an ATS tailor that only rewrites
          what your profile can already prove.
        </p>
        <LandingPreview />
      </section>
      <section className="flex items-center px-6 py-12 sm:px-10 lg:px-14">
        <div className="w-full max-w-md">
          <Suspense fallback={<p className="text-sm text-muted">Loading sign in…</p>}>
            <SignInPanel />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
