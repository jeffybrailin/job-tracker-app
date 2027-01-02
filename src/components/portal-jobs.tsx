"use client";

import { useActionState, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { addManualApplication, type ProfileActionState } from "@/app/dashboard/actions";
import { PORTALS, type Portal, type PortalJob, type PortalQuery, type PortalResult } from "@/lib/portals/model";

type Search = Omit<PortalQuery,"provider"|"page">;
const initialSave:ProfileActionState={};

function Card({job,provider}:{job:PortalJob;provider:Portal}) {
  const [saved,save,pending]=useActionState(addManualApplication,initialSave);
  return <li className="flex min-w-0 flex-col rounded-xl border border-rule bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h4 className="min-w-0 text-base font-semibold leading-snug text-ink">{job.title}</h4>
      <span className="rounded-md bg-surface px-2 py-1 text-xs text-muted">{provider==="youth4work"?"Youth4work":"JobsForce India"}</span>
    </div>
    <p className="mt-1 text-sm font-medium text-ink">{job.company}</p>
    <p className="mt-1 text-sm text-muted">{job.place}{job.kind?" · "+job.kind:""}</p>
    <p className="mt-2 text-xs text-muted">{job.experience?"Experience: "+job.experience:"Experience not stated"}{job.salary?" · "+job.salary:""}</p>
    <p className="mt-1 text-xs text-muted">{job.posted?"Posted "+job.posted:"Posting date not stated"}{job.deadline?" · Closing "+job.deadline:""}</p>
    {job.agency&&<p className="mt-2 text-xs text-muted">Agency listing. Hiring employer is not disclosed.</p>}
    <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
      <a href={job.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-sm font-medium text-on-primary">View & apply ↗</a>
      <form action={save}>
        <input type="hidden" name="company" value={job.company}/>
        <input type="hidden" name="title" value={job.title}/>
        <input type="hidden" name="url" value={job.url}/>
        <Button type="submit" variant="outline" size="sm" loading={pending} disabled={saved.saved===true}>{saved.saved?"Saved":"Save to tracker"}</Button>
      </form>
    </div>
    {saved.error&&<p role="alert" className="mt-2 text-xs text-stale">{saved.error}</p>}
  </li>;
}

function ProviderResults({provider,search}:{provider:Portal;search:Search}) {
  const source=PORTALS.find(item=>item.id===provider)!;
  const [page,setPage]=useState(1);
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<PortalResult|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const ac=new AbortController();
    let live=true;
    // The search belongs to the user's explicit portal request. Do not wait
    // for this network operation when loading the official employer catalog.
    void Promise.resolve().then(async()=>{
      if (!live) return;
      setLoading(true);setError("");
      try {
        const response=await fetch("/api/jobs/portals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...search,provider,page}),signal:ac.signal});
        const body=await response.json();
        if (!response.ok) throw new Error(typeof body.error==="string"?body.error:"Portal unavailable.");
        if (live) setResult(body as PortalResult);
      } catch (e) {
        if(live){setResult(null);setError(e instanceof Error?e.message:"Portal unavailable.");}
      } finally {if(live)setLoading(false);}
    });
    return ()=>{live=false;ac.abort();};
  },[search,provider,page,retry]);
  return <section aria-label={source.label+" results"} className="mt-6">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><h3 className="text-lg font-semibold text-ink">{source.label}</h3>
        <p className="mt-1 text-xs text-muted">{provider==="youth4work"?"Public employer and government postings":"Agency and named-employer postings"} · Listed by provider, not independently verified</p></div>
      {!loading&&result&&<p className="text-sm text-muted">Page {result.page} · {result.jobs.length} shown{result.total!==null?" · "+result.total.toLocaleString("en-IN")+" matches reported":""}</p>}
    </div>
    {loading?<p role="status" className="mt-3 rounded-lg border border-rule bg-card p-4 text-sm text-muted">Searching {source.label} live…</p>:error?<div className="mt-3 rounded-lg border border-rule bg-card p-4">
      <p role="alert" className="text-sm text-muted">{error}</p><Button variant="outline" size="sm" className="mt-2" onClick={()=>setRetry(x=>x+1)}>Retry</Button>
    </div>:result&&<>
      {result.jobs.length?<ul className="mt-3 grid gap-3 sm:grid-cols-2">{result.jobs.map(job=><Card key={job.id} job={job} provider={provider}/>)}</ul>:<p className="mt-3 rounded-lg border border-rule bg-card p-4 text-sm text-muted">No eligible listings shown on this page for these filters. Try another role, city, or the next page if available.</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Previous {source.label}</Button>
        <span className="text-xs text-muted">Checked {new Date(result.checkedAt).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"})} IST</span>
        <Button variant="outline" size="sm" disabled={!result.more} onClick={()=>setPage(p=>p+1)}>Next {source.label}</Button>
      </div>
      {!result.more&&page===source.maxPage&&<p className="mt-2 text-xs text-muted">Provider page limit reached. Narrow the query or city to see other matches.</p>}
    </>}
  </section>;
}

export function portalLinks(q:string,city:string) {
  const keyword=q.trim();
  const location=city.trim()||"India";
  const slug=(v:string)=>encodeURIComponent(v.trim().toLowerCase().replace(/\s+/g,"-"));
  return [
    {name:"LinkedIn",url:"https://www.linkedin.com/jobs/search/?"+new URLSearchParams({keywords:keyword,location})},
    {name:"Naukri",url:keyword?"https://www.naukri.com/"+slug(keyword)+"-jobs"+(location==="India"?"":"-in-"+slug(location)):location==="India"?"https://www.naukri.com/":"https://www.naukri.com/jobs-in-"+slug(location)},
    {name:"Indeed",url:"https://in.indeed.com/jobs?"+new URLSearchParams({q:keyword,l:location})},
    {name:"foundit",url:"https://www.foundit.in/"},
    {name:"Internshala",url:keyword?"https://internshala.com/internships/keywords-"+slug(keyword):"https://internshala.com/internships/"},
    {name:"Unstop",url:"https://unstop.com/jobs"},
    {name:"Wellfound",url:"https://wellfound.com/jobs"},
    {name:"Jooble",url:"https://in.jooble.org/"},
  ];
}

export function PortalJobs({initial}:{initial:Search}) {
  const [q,setQ]=useState(initial.q);
  const [city,setCity]=useState(initial.city);
  const [type,setType]=useState(initial.type);
  const [entry,setEntry]=useState(initial.entry);
  const [search,setSearch]=useState<Search>(initial);
  const [filter,setFilter]=useState<Portal|"all">("all");
  const [revision,bump]=useState(0);
  function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSearch({q:q.trim(),city:city.trim(),type,entry});bump(x=>x+1);
  }
  return <>
    <form onSubmit={submit} className="mt-4 grid gap-3 rounded-xl border border-rule bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm text-ink">Role or skill
        <input value={q} onChange={e=>setQ(e.target.value)} maxLength={100} placeholder="e.g. software, Python, VLSI" className="mt-1 h-10 w-full rounded-lg border border-rule bg-paper px-3"/>
      </label>
      <label className="text-sm text-ink">City (India)
        <input value={city} onChange={e=>setCity(e.target.value)} maxLength={80} placeholder="All India, or Chennai" className="mt-1 h-10 w-full rounded-lg border border-rule bg-paper px-3"/>
      </label>
      <label className="text-sm text-ink">Job type
        <select className="mt-1 h-10 w-full rounded-lg border border-rule bg-paper px-2" value={type} onChange={e=>setType(e.target.value as Search["type"])}>
          <option value="">Any type</option><option value="internship">Internship</option><option value="full-time">Full-time</option><option value="part-time">Part-time</option>
        </select>
      </label>
      <div className="flex flex-col justify-end gap-2">
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={entry} onChange={e=>setEntry(e.target.checked)}/> Fresher search</label>
        <Button type="submit">Search live portals</Button>
      </div>
    </form>
    <div className="mt-3 flex flex-wrap gap-2">
      {["Software engineer","Data analyst","AI engineer","VLSI","Python"].map(role=><Button key={role} variant="outline" size="sm" onClick={()=>{setQ(role);setSearch({q:role,city,type,entry});bump(x=>x+1);}}>{role}</Button>)}
      <Button variant="outline" size="sm" onClick={()=>{setQ("");setCity("");setType("");setEntry(false);setSearch({q:"",city:"",type:"",entry:false});bump(x=>x+1);}}>Show all jobs</Button>
    </div>
    <p className="mt-2 text-xs text-muted">Only role, city and filters are sent to these public job tools. Fresher search excludes senior roles and requires stated entry-level evidence. Verify batch eligibility in the posting.</p>
    <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Connected job portals">
      <Button size="sm" variant={filter==="all"?"primary":"outline"} onClick={()=>setFilter("all")}>All live portals</Button>
      {PORTALS.map(portal=><Button key={portal.id} size="sm" variant={filter===portal.id?"primary":"outline"} onClick={()=>setFilter(portal.id)}>{portal.label}</Button>)}
    </div>
    <p className="mt-2 text-xs text-muted">Two read-only MCP connections. Results are retrieved on demand and are not counted as verified employer jobs. A provider-reported open listing is not a guarantee of eligibility.</p>
    {PORTALS.filter(source=>filter==="all"||source.id===filter).map(source=><ProviderResults key={source.id+revision} provider={source.id} search={search}/>)}
    <section className="mt-7 rounded-xl border border-rule bg-card p-4" aria-label="Other job portals">
      <h3 className="text-base font-semibold text-ink">Search other job portals</h3>
      <p className="mt-1 text-sm text-muted">LinkedIn, Naukri and the others below open their own sites. Their listings are not imported or available inside Grow Track without authorized feeds.</p>
      <div className="mt-3 flex flex-wrap gap-2">{portalLinks(search.q,search.city).map(item=><a key={item.name} href={item.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-rule px-3 py-2 text-sm text-primary hover:bg-surface">{item.name} ↗</a>)}</div>
    </section>
  </>;
}
