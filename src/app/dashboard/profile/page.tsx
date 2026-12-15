import { Suspense } from "react";
import { GitHubSync } from "@/components/github-sync";
import { PageHeader } from "@/components/page-header";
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
      <PageHeader
        title="My profile"
        description="Your name, links, GitHub, and resume. Edit anything the parser gets wrong."
      />
      <ProfileForm profile={profile} />
      <GitHubSync initial={profile.github_data_json} />
      <ResumeStudio initialResume={profile.parsed_resume_json} />
    </div>
  );
}
