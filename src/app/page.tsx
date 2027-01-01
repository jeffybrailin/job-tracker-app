import Link from "next/link";
import { Contours } from "@/components/contours";
import { Sprout } from "lucide-react";
import { Suspense } from "react";
import { LandingPreview } from "@/components/landing-preview";
import { SignInPanel } from "@/components/sign-in-panel";
import { supabaseConfigured } from "@/lib/supabase/env";

export default function HomePage() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[1440px] items-center gap-6 p-4 sm:p-8 lg:grid-cols-2 lg:gap-x-10">
      <section className="relative isolate flex flex-col justify-center overflow-hidden rounded-2xl bg-[#122e28] px-6 py-8 text-white sm:p-10 lg:min-h-[calc(100dvh-4rem)] lg:justify-start lg:px-14 lg:pb-52">
        <p className="flex items-center gap-2 font-wordmark text-xl font-semibold tracking-tight"><Sprout size={28} aria-hidden />Grow Track</p>
        <h1 className="mt-8 text-[clamp(1.7rem,4vw,3.5rem)] leading-[1.12] font-semibold tracking-tight lg:mt-[14vh]">
          Find your next job.<br /><span className="text-[#b9d3c8]">Track every step.</span>
        </h1>
        <p className="mt-5 max-w-md text-base leading-relaxed text-[#d2dfda] sm:text-lg">
          Explore jobs and internships, compare your resume with a role and keep track of every application.
        </p>
        <Contours />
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
        <nav aria-label="Policies" className="mt-5 flex flex-wrap justify-center gap-4 text-xs text-muted"><Link href="/privacy" className="hover:text-primary">Privacy</Link><Link href="/terms" className="hover:text-primary">Terms</Link></nav>
      </section>
    </main>
  );
}
