import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/dashboard-data";
import { field } from "@/lib/portals/model";
import { PortalJobs } from "@/components/portal-jobs";

export default function PortalJobsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  return <Suspense fallback={<p className="p-6 text-sm text-muted">Loading job portals…</p>}><PortalPage searchParams={searchParams}/></Suspense>;
}
async function PortalPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  await requireUser();
  const params=await searchParams;
  const one=(value:string|string[]|undefined)=>Array.isArray(value)?value[0]:value;
  const requested=one(params.type);
  const type=requested==="internship"||requested==="full-time"||requested==="part-time"?requested:"";
  const initial={q:field(one(params.q)),city:field(one(params.city),80),type,entry:one(params.entry)==="yes"} as const;
  return <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
    <nav aria-label="Job search views" className="mb-4 flex flex-wrap gap-2">
      <Link className="rounded-lg border border-rule bg-card px-3 py-2 text-sm text-ink" href="/dashboard/live-jobs">Employer jobs</Link>
      <span aria-current="page" className="rounded-lg bg-primary px-3 py-2 text-sm text-on-primary">Live job portals</span>
    </nav>
    <h1 className="text-2xl font-semibold tracking-tight text-ink">Live job portals</h1>
    <p className="mt-1 text-sm text-muted">Search additional Indian job portals from one place. Open the original listing to verify and apply.</p>
    <PortalJobs initial={initial}/>
  </div>;
}
