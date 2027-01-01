import { Suspense } from "react";
import { CopilotPanel } from "@/components/copilot-panel";
import { PageHeader } from "@/components/page-header";
import { requireUser, searchJobs } from "@/lib/dashboard-data";

export default function CopilotPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Loading copilot…</p>}>
      <Copilot />
    </Suspense>
  );
}

async function Copilot() {
  await requireUser();
  const catalog = await searchJobs({ page: 1, pageSize: 20, city: "all", freshness: "active", category: "for-you" });
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Career copilot"
        description="Explanations, comparisons, and checklists from text already stored. A missing skill is not added to your resume, and a match is not a selection."
      />
      <CopilotPanel jobs={catalog.jobs.map((job) => ({ id: job.id, title: job.title, company: job.company }))} />
    </div>
  );
}
