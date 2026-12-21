import { Suspense } from "react";
import { OnboardingForm } from "@/components/onboarding-form";
import { loadProfile, requireUser } from "@/lib/dashboard-data";

export default function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading setup…</p>}>
      <Onboarding searchParams={searchParams} />
    </Suspense>
  );
}

async function Onboarding({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const notice = Array.isArray(params.notice) ? params.notice[0] : params.notice;
  const { user } = await requireUser();
  const profile = await loadProfile(user.id);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="text-[1.75rem] font-semibold leading-9 text-ink">Set up Grow Track</h1>
      {notice === "save" ? <p className="mt-2 text-sm text-warn">Those preferences could not be saved.</p> : null}
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
        This is optional. Completed setup is not shown again on the overview.
      </p>
      <div className="mt-6">
        <OnboardingForm initial={profile?.student_profile_json ?? null} />
      </div>
    </div>
  );
}
