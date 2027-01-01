import { Sprout } from "lucide-react";
import { Suspense } from "react";
import { LandingPreview } from "@/components/landing-preview";
import { SignInPanel } from "@/components/sign-in-panel";
import { supabaseConfigured } from "@/lib/supabase/env";

export default function HomePage() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[1600px] items-center gap-6 p-4 sm:p-8 lg:grid-cols-[1.15fr_1fr] lg:gap-x-10">
      <section className="relative isolate flex flex-col justify-center overflow-hidden rounded-3xl bg-[#224fdb] px-6 py-8 text-white sm:p-10 lg:min-h-[calc(100dvh-4rem)] lg:px-14 lg:pb-64">
        <p className="flex items-center gap-2 font-wordmark text-xl font-extrabold tracking-tight"><Sprout size={28} aria-hidden />Grow Track</p>
        <h1 className="mt-8 max-w-lg font-wordmark text-4xl leading-[1.09] font-extrabold tracking-tight sm:text-5xl xl:text-6xl">
          Find your next job.<br /><span className="text-[#87ffe0]">Track every step.</span>
        </h1>
        <p className="mt-5 max-w-md text-base leading-relaxed text-blue-50 sm:text-lg">
          Discover internships and jobs, check your resume against a role and follow each application in one place.
        </p>
        <div aria-hidden className="absolute right-0 bottom-0 -z-10 hidden h-60 w-full bg-[url('/flight.svg')] bg-contain bg-right-bottom bg-no-repeat lg:block" />
      </section>
      <section className="mx-auto w-full max-w-md">
        <div>
          <Suspense fallback={<p className="text-sm text-muted">Loading sign in…</p>}>
            {supabaseConfigured() ? <SignInPanel /> : (
              <section className="rounded-xl border border-rule bg-card p-6 sm:p-8">
                <h2 className="text-xl font-semibold text-ink">Sign-in is not set up here yet</h2>
                <p className="mt-2 text-sm leading-6 text-muted">This deployment needs its Supabase settings before you can sign in. No account data or demo jobs are shown.</p>
              </section>
            )}
          </Suspense>
        </div>
        <LandingPreview />
      </section>
    </main>
  );
}
