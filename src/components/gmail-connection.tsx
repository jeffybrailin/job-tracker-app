"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Status = {configured:boolean; connected:boolean; email:string|null; lastSuccess:string|null; redirectUri:string|null};
type SyncResult = {connected?:boolean; imported?:number; more?:boolean; skipped?:boolean; warning?:string; error?:string};
const SYNC_EVENT = "gt-gmail-sync";
async function locked<T>(action:()=>Promise<T>):Promise<T|undefined> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request("grow-track-gmail", {ifAvailable:true}, lock=>lock?action():Promise.resolve(undefined));
  }
  return action();
}
async function sync(manual:boolean) {
  return locked(async()=>{
    const response=await fetch("/api/gmail/sync",{method:"POST",cache:"no-store",headers:{"x-grow-track-sync":manual?"manual":"auto"}});
    return await response.json() as SyncResult;
  });
}

// The authenticated dashboard owns exactly one visible-browser sync loop.
// Non-connected browsers never read Gmail. Apps Script remains independent.
export function GmailAutoSync() {
  const router=useRouter();
  useEffect(()=>{
    let pending=false, stopped=false;
    async function run() {
      if (pending || document.hidden || stopped) return;
      pending=true;
      try {
        const status=await fetch("/api/gmail/status",{cache:"no-store"}).then(res=>res.json()) as Status;
        if (!status.connected || stopped) return;
        const result=await sync(false);
        if (stopped || !result) return;
        window.dispatchEvent(new CustomEvent(SYNC_EVENT,{detail:result}));
        if (result.imported) router.refresh();
      } catch { /* The mail panel can show errors and retry manually. */ }
      finally { pending=false; }
    }
    const timer=window.setInterval(run,15*60*1000);
    document.addEventListener("visibilitychange",run);
    void run();
    return ()=>{ stopped=true; window.clearInterval(timer); document.removeEventListener("visibilitychange",run); };
  },[router]);
  return null;
}

export function GmailConnection({configuredHint}:{configuredHint:boolean}) {
  const [status,setStatus]=useState<Status>();
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState("");
  const mounted=useRef(false);
  const router=useRouter();
  const load=useCallback(async()=>{
    try {
      const res=await fetch("/api/gmail/status",{cache:"no-store"});
      if (!res.ok) throw new Error();
      const data=await res.json() as Status;
      if (mounted.current) setStatus(data);
    } catch { if(mounted.current) setNotice("Could not check Gmail connection."); }
  },[]);
  useEffect(()=>{
    mounted.current=true;
    const outcome=new URL(window.location.href).searchParams.get("gmail");
    const notices:Record<string,string>={connected:"Gmail connected. First sync will start when the dashboard is open.",
      denied:"Google access was not granted.",expired:"Connection request expired. Try again.",failed:"Gmail could not connect. Check the preview redirect URL and try again."};
    if (outcome && notices[outcome]) {
      queueMicrotask(()=>{if(mounted.current)setNotice(notices[outcome]);});
      const url=new URL(window.location.href); url.searchParams.delete("gmail");
      window.history.replaceState(null,"",url);
    }
    void Promise.resolve().then(load);
    const onSync=(event:Event)=>{
      const result=(event as CustomEvent<SyncResult>).detail;
      if (result.error) setNotice(result.error);
      else if (result.imported !== undefined) setNotice(result.imported+" recruiting updates imported."+ (result.more?" More messages may be available on later syncs.":""));
      void load();
    };
    window.addEventListener(SYNC_EVENT,onSync);
    return ()=>{mounted.current=false; window.removeEventListener(SYNC_EVENT,onSync);};
  },[load]);
  async function connect() {
    if(pending)return; setPending(true); setNotice("");
    try {
      const res=await fetch("/api/gmail/connect",{method:"POST",cache:"no-store"});
      const data=await res.json();
      if (!res.ok || typeof data.url!=="string" || new URL(data.url).origin!=="https://accounts.google.com") throw new Error(data.error||"Could not start Gmail connection.");
      window.location.assign(data.url);
    } catch(e) {setNotice(e instanceof Error?e.message:"Could not connect.");setPending(false);}
  }
  async function manualSync() {
    if(pending)return;setPending(true);
    try {
      const result=await sync(true);
      if(!result){setNotice("A sync is already running. Try again shortly.");return;}
      setNotice(result.error|| (result.skipped?"Wait a minute before syncing again.":!result.connected?"Connect Gmail first.":(result.imported??0)+" recruiting updates imported."+(result.more?" More messages may be available on later syncs.":"")));
      if(result.imported)router.refresh();
    } catch {setNotice("Could not sync Gmail.");}
    finally{await load();setPending(false);}
  }
  async function disconnect() {
    if(pending)return;setPending(true);
    try {
      const result=await locked(async()=>{
        const response=await fetch("/api/gmail/disconnect",{method:"POST",cache:"no-store"});
        const data=await response.json() as SyncResult;
        if(!response.ok)throw new Error(data.error||"Could not disconnect.");
        return data;
      });
      setNotice(result?result.warning||"Gmail disconnected. Imported updates and Apps Script settings are unchanged.":"A sync is running. Try disconnecting again shortly.");
    } catch(e){setNotice(e instanceof Error?e.message:"Could not disconnect.");}
    finally{await load();setPending(false);}
  }
  return <section className="rounded-[10px] border border-rule bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold text-ink">Gmail</h2>
      <span className="text-xs font-medium text-muted">{!status?"Checking…":status.connected?"Connected":"Not connected"}</span>
    </div>
    {status?.connected ? <><p className="mt-2 text-sm text-ink break-all">{status.email}</p>
      <p className="mt-1 text-sm text-muted">{status.lastSuccess?"Last sync: "+new Date(status.lastSuccess).toLocaleString():"Waiting for first sync."}</p>
      <div className="mt-4 flex flex-wrap gap-2"><Button type="button" loading={pending} onClick={manualSync}>Sync now</Button><Button type="button" variant="outline" disabled={pending} onClick={disconnect}>Disconnect Gmail</Button></div></> :
      <><p className="mt-2 text-sm leading-6 text-muted">Connect your Gmail to find recent recruitment emails and update matching applications. Read-only access: no sending, deleting, attachments or external AI processing.</p>
      {status?.configured?<Button type="button" className="mt-4" loading={pending} onClick={connect}>Connect Gmail</Button>:<p className="mt-3 text-sm text-muted">{configuredHint?"Use the authorized preview URL to connect.":"Gmail OAuth is not configured on this build. Paste an email or use Apps Script in Settings."}</p>}</>}
    {status?.configured&&<p className="mt-3 text-xs text-muted">Private preview · Connection is stored encrypted in this browser for up to 7 days. Sync every 15 minutes while the dashboard is open. Apps Script is separate for background sync.</p>}
    {notice&&<p role="status" className="mt-3 text-sm text-ink">{notice}</p>}
  </section>;
}
