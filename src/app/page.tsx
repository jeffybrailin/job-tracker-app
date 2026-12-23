import { Suspense } from "react";
import { LandingPreview } from "@/components/landing-preview";
import { SignInPanel } from "@/components/sign-in-panel";
import { supabaseConfigured } from "@/lib/supabase/env";

export default function HomePage() {
  return (
    <main className="grid min-h-full flex-1 lg:grid-cols-2">
      <section className="border-b border-rule px-6 py-12 sm:px-10 lg:border-b-0 lg:border-r lg:px-14 lg:py-16">
        <p className="font-wordmark text-[28px] font-semibold leading-snug text-ink">Grow Track</p>
        <h1 className="mt-8 max-w-xl text-[2.5rem] font-semibold leading-tight tracking-tight text-ink sm:text-[3.25rem]">
          Save roles and track the applications you actually submit.
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-6 text-muted">
          Find openings, keep a resume on file, and attach recruitment email when it clearly matches
          a role. Grow Track does not mark a job applied just because you opened it.
        </p>
        <LandingPreview />
      </section>
      <section className="flex items-center px-6 py-12 sm:px-10 lg:px-14">
        <div className="w-full max-w-md">
          <Suspense fallback={<p className="text-sm text-muted">Loading sign in…</p>}>
            {supabaseConfigured() ? <SignInPanel /> : (
              <section className="rounded-xl border border-rule bg-card p-6 sm:p-8">
                <h2 className="text-xl font-semibold text-ink">Sign-in is not set up here yet</h2>
                <p className="mt-2 text-sm leading-6 text-muted">This deployment needs its Supabase settings before you can sign in. No account data or demo jobs are shown.</p>
              </section>
            )}
          </Suspense>
        </div>
      </section>
    </main>
  );
}
