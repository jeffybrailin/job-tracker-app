import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireUser } from "@/lib/dashboard-data";
import catalog from "@/lib/student-opportunities/catalog.json";
import { KINDS, SOURCES, visibleOpportunities } from "@/lib/student-opportunities/model";

const date = new Intl.DateTimeFormat("en-IN", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Kolkata" });
const sources = [
  ["LinkedIn jobs","https://www.linkedin.com/jobs/search/?location=India&f_TPR=r86400"],["Naukri jobs","https://www.naukri.com/jobs-in-india"],
  ["Unstop jobs","https://unstop.com/jobs"],["Unstop internships","https://unstop.com/internships"],["Unstop hackathons","https://unstop.com/hackathons"],
  ["Devpost","https://devpost.com/hackathons"],["KnowAFest","https://www.knowafest.com/"],["Devfolio","https://devfolio.co/hackathons"],["MLH","https://www.mlh.com/events"]
];
export default function OpportunitiesPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  return <Suspense fallback={<p className="p-6 text-sm text-muted">Loading opportunities…</p>}><StudentBoard searchParams={searchParams}/></Suspense>;
}
async function StudentBoard({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  await requireUser();
  const params=await searchParams;
  const one=(key:string)=>typeof params[key]==="string" ? params[key] as string : "";
  const q=one("q").slice(0,100),kind=one("kind"),source=one("source"),free=one("free")==="yes";
  await connection();
  // Server-only, request-time clock: expired rows must never be cached at build time.
  // eslint-disable-next-line react-hooks/purity
  const now=Date.now();
  const all=visibleOpportunities(catalog,now);
  const rows=visibleOpportunities(catalog,now,{q,kind,source,free});
  return <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight text-ink">Student opportunities</h1>
    <p className="mt-2 text-sm text-muted">Discover jobs, internships and competitions from original public listings. Curated links, not a complete portal mirror or verified-open employer feed. Confirm availability, eligibility and fees on the source before applying.</p>
    <nav aria-label="More jobs" className="mt-4 flex flex-wrap gap-2"><Link className="rounded-md border border-rule bg-card px-3 py-2 text-sm font-medium text-primary" href="/dashboard/live-jobs?category=all&city=india&availability=confirmed">All verified India opportunities →</Link><Link className="rounded-md border border-rule bg-card px-3 py-2 text-sm font-medium text-primary" href="/dashboard/portal-jobs">Search job portals →</Link><a className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-ink" href="https://www.linkedin.com/jobs/search/?location=India&f_TPR=r86400" target="_blank" rel="noopener noreferrer">LinkedIn latest ↗</a><a className="rounded-md border border-rule bg-card px-3 py-2 text-sm text-ink" href="https://www.naukri.com/jobs-in-india" target="_blank" rel="noopener noreferrer">Naukri India ↗</a></nav>
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {KINDS.map(k=><Link key={k} href={"/dashboard/opportunities?kind="+encodeURIComponent(k)} className="rounded-lg border border-rule bg-card p-4"><span className="text-sm text-muted">{k}s</span><span className="mt-1 block text-2xl font-semibold text-ink">{all.filter(i=>i.kind===k).length}</span></Link>)}
    </div>
    <form className="mt-6 flex flex-wrap items-end gap-3 rounded-lg border border-rule bg-card p-4">
      <label className="min-w-40 flex-1 text-sm text-ink">Search<input name="q" defaultValue={q} maxLength={100} placeholder="Role, organizer, Chennai…" className="mt-1 block w-full rounded-md border border-rule bg-card px-3 py-2 text-ink"/></label>
      <label className="text-sm text-ink">Type<select name="kind" defaultValue={kind} className="mt-1 block rounded-md border border-rule bg-card px-3 py-2"><option value="">All types</option>{KINDS.map(k=><option key={k}>{k}</option>)}</select></label>
      <label className="text-sm text-ink">Source<select aria-label="Source" name="source" defaultValue={source} className="mt-1 block rounded-md border border-rule bg-card px-3 py-2"><option value="">All sources</option>{SOURCES.map(s=><option key={s}>{s}</option>)}</select></label>
      <label className="flex items-center gap-2 py-2 text-sm text-ink"><input type="checkbox" name="free" value="yes" defaultChecked={free}/> No stated entry fee</label>
      <button className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary">Filter</button><Link className="py-2 text-sm text-muted" href="/dashboard/opportunities">Reset</Link>
    </form>
    <h2 className="mt-6 text-sm font-medium text-muted">{rows.length} matching listings · reviewed within the last 72 hours · known expired entries hidden</h2>
    <div className="mt-3 space-y-3">
      {rows.map(item=><article key={item.url} className="rounded-lg border border-rule bg-card p-4 sm:p-5">
        <div className="flex flex-wrap justify-between gap-3">
          <div><p className="text-xs font-medium text-muted">{item.source} · {item.kind}</p><h3 className="mt-1 text-lg font-semibold text-ink">{item.title}</h3><p className="mt-1 text-sm text-muted">{item.organizer} · {item.location}</p></div>
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="self-start rounded-md border border-rule px-3 py-2 text-sm font-medium text-ink">Open original ↗</a>
        </div>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-muted">{item.deadlineType}{item.deadline?" (IST)":""}</dt><dd className="font-medium text-ink">{item.deadline?date.format(new Date(item.deadline)):"Not stated · availability unconfirmed"}</dd></div><div><dt className="text-muted">Fee</dt><dd className="text-ink">{item.fee}</dd></div><div className="sm:col-span-2"><dt className="text-muted">Eligibility / details</dt><dd className="text-ink">{item.eligibility}</dd></div></dl>
        <p className="mt-3 text-xs text-muted">Source link reviewed: {date.format(new Date(item.checkedAt))} IST</p>
      </article>)}
      {!rows.length&&<p className="rounded-lg border border-rule bg-card p-5 text-sm text-muted">No recently checked listings match. Try another filter or browse the original portals below. No expired listings are substituted.</p>}
    </div>
    <section className="mt-8 rounded-lg border border-rule bg-card p-5"><h2 className="font-semibold text-ink">Browse more opportunities</h2><p className="mt-1 text-sm text-muted">Official portal links for opportunities not included in this curated list.</p><div className="mt-3 flex flex-wrap gap-2">{sources.map(([label,url])=><a key={url} href={url} target="_blank" rel="noopener noreferrer" className="rounded-md border border-rule px-3 py-2 text-sm text-ink">{label} ↗</a>)}</div><Link href="/dashboard/live-jobs" className="mt-4 inline-block text-sm font-medium text-primary">Explore employer jobs →</Link></section>
  </div>;
}
