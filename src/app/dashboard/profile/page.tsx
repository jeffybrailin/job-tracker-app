import { Suspense } from "react";
import { GitHubSync } from "@/components/github-sync";
import { ProfileForm } from "@/components/profile-form";
import { ResumeStudio } from "@/components/resume-studio";
import { blankProfile, loadProfile, requireUser } from "@/lib/dashboard-data";

export default function ProfilePage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening your profile…</p>}>
      <ProfileStudio />
    </Suspense>
  );
}

async function ProfileStudio() {
  const { user } = await requireUser();
  const profile = (await loadProfile(user.id)) ?? blankProfile(user.id);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
      <div>
        <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">Master profile</p>
        <h1 className="mt-3 font-display text-5xl leading-[0.98] tracking-tight">
          Proof of work, kept current.
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
          Name, headline, and the four links. Then sync GitHub and drop a LinkedIn or resume PDF
          so the rest is not typed by hand.
        </p>
      </div>
      <ProfileForm profile={profile} />
      <GitHubSync initial={profile.github_data_json} />
      <ResumeStudio initialResume={profile.parsed_resume_json} />
    </div>
  );
}
