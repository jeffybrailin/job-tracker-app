"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Counters = { scanned: number; imported: number; duplicate: number; ignored: number; lastError: string | null };
type Status = {
  configured: boolean;
  restricted?: boolean;
  connected: boolean;
  email: string | null;
  lastSuccess: string | null;
  redirectUri: string | null;
  counters?: Counters;
  pendingReview?: number | null;
};
type SyncResult = { connected?: boolean; imported?: number; more?: boolean; skipped?: boolean; warning?: string; error?: string };
const SYNC_EVENT = "gt-gmail-sync";

async function locked<T>(action: () => Promise<T>): Promise<T | undefined> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request("grow-track-gmail", { ifAvailable: true }, (lock) => lock ? action() : Promise.resolve(undefined));
  }
  return action();
}

async function sync(manual: boolean) {
  return locked(async () => {
    const response = await fetch("/api/gmail/sync", { method: "POST", cache: "no-store", headers: { "x-grow-track-sync": manual ? "manual" : "auto" } });
    return await response.json() as SyncResult;
  });
}

export function GmailAutoSync() {
  const router = useRouter();
  useEffect(() => {
    let pending = false;
    let stopped = false;
    let timer: number | undefined;
    const schedule = (delay: number) => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (!stopped) timer = window.setTimeout(run, delay);
    };
    async function run() {
      if (pending || stopped) return;
      if (document.hidden) {
        schedule(60000);
        return;
      }
      pending = true;
      let nextDelay = 15 * 60 * 1000;
      let wasConnected = false;
      try {
        const status = await fetch("/api/gmail/status", { cache: "no-store" }).then((res) => res.json()) as Status;
        if (!status.configured || !status.connected || stopped) return;
        wasConnected = true;
        const result = await sync(false);
        if (stopped || !result) return;
        if (result.more) nextDelay = 60000;
        window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: result }));
        if (result.imported) router.refresh();
      } catch {
        if (wasConnected && !stopped) {
          window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { connected: true, error: "Automatic sync is temporarily unavailable. It will retry." } }));
        }
      } finally {
        pending = false;
        schedule(nextDelay);
      }
    }
    document.addEventListener("visibilitychange", run);
    void run();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [router]);
  return null;
}

export function GmailConnection({ configuredHint }: { configuredHint: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [syncFailed, setSyncFailed] = useState(false);
  const mounted = useRef(false);
  const router = useRouter();
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/gmail/status", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json() as Status;
      if (mounted.current) setStatus(data);
    } catch {
      if (mounted.current) setNotice("Could not check Gmail connection.");
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const outcome = new URL(window.location.href).searchParams.get("gmail");
    const notices: Record<string, string> = {
      connected: "Gmail connected. Automatic tracking has started.",
      denied: "Google access was not granted.",
      expired: "Connection request expired. Try again.",
      failed: "Gmail could not connect. Check the preview redirect URL and try again.",
    };
    if (outcome && notices[outcome]) {
      queueMicrotask(() => {
        if (mounted.current) setNotice(notices[outcome]);
      });
      const url = new URL(window.location.href);
      url.searchParams.delete("gmail");
      window.history.replaceState(null, "", url);
    }
    void Promise.resolve().then(load);
    const onSync = (event: Event) => {
      const result = (event as CustomEvent<SyncResult>).detail;
      setSyncFailed(Boolean(result.error && result.connected));
      if (result.error) setNotice(result.error);
      else if (result.imported !== undefined) setNotice(result.imported === 1 ? "1 recruitment update received automatically." : result.imported + " recruitment updates received automatically.");
      if (result.more) setNotice("Syncing recent recruitment updates. More will appear automatically.");
      void load();
    };
    window.addEventListener(SYNC_EVENT, onSync);
    return () => {
      mounted.current = false;
      window.removeEventListener(SYNC_EVENT, onSync);
    };
  }, [load]);

  async function connect() {
    if (pending) return;
    setPending(true);
    setNotice("");
    try {
      const res = await fetch("/api/gmail/connect", { method: "POST", cache: "no-store" });
      const data = await res.json();
      if (!res.ok || typeof data.url !== "string" || new URL(data.url).origin !== "https://accounts.google.com") {
        throw new Error(data.error || "Could not start Gmail connection.");
      }
      window.location.assign(data.url);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not connect.");
      setPending(false);
    }
  }
  async function manualSync() {
    if (pending) return;
    setPending(true);
    try {
      const result = await sync(true);
      if (!result) {
        setNotice("A sync is already running. Try again shortly.");
        return;
      }
      setSyncFailed(Boolean(result.error && result.connected));
      setNotice(result.error || (result.skipped ? "Automatic sync will retry shortly." : !result.connected ? "Connect Gmail first." : (result.imported ?? 0) + " recruitment updates received."));
      if (result.imported) router.refresh();
    } catch {
      setNotice("Could not sync Gmail. Automatic tracking will retry.");
      setSyncFailed(true);
    } finally {
      await load();
      setPending(false);
    }
  }
  async function disconnect() {
    if (pending) return;
    setPending(true);
    try {
      const result = await locked(async () => {
        const response = await fetch("/api/gmail/disconnect", { method: "POST", cache: "no-store" });
        const data = await response.json() as SyncResult;
        if (!response.ok) throw new Error(data.error || "Could not disconnect.");
        return data;
      });
      setNotice(result ? result.warning || "Gmail disconnected. Previously tracked updates and Apps Script settings are unchanged." : "A sync is running. Try disconnecting again shortly.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not disconnect.");
    } finally {
      await load();
      setPending(false);
    }
  }

  const counters = status?.counters;
  return <section className="rounded-[10px] border border-rule bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold text-ink">Gmail</h2>
      <span className="text-xs font-medium text-muted">{!status ? "Checking…" : status.connected ? (status.restricted ? "Tracking paused" : "Automatic tracking on") : "Not connected"}</span>
    </div>
    {status?.connected ? <>
      <p className="mt-2 break-all text-sm text-ink">{status.email}</p>
      <p className="mt-1 text-sm text-muted">{status.restricted ? "Gmail tracking is limited to authorized test accounts. You can still disconnect." : status.lastSuccess ? "Last sync: " + new Date(status.lastSuccess).toLocaleString() : "Automatic sync is starting…"}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {syncFailed && status.configured && <Button type="button" loading={pending} onClick={manualSync}>Retry sync</Button>}
        <Button type="button" variant="outline" disabled={pending} onClick={disconnect}>Disconnect Gmail</Button>
      </div>
    </> : <>
      <p className="mt-2 text-sm leading-6 text-muted">Connect once to track recruiting emails automatically, including older receipts. Read-only: relevant scheduling text is checked, short safe excerpts retained; no attachments downloaded, sending or deleting mail.</p>
      {status ? (status.configured ? <Button type="button" className="mt-4" loading={pending} onClick={connect}>Connect Gmail</Button> : <p className="mt-3 text-sm text-muted">{status.restricted ? "Direct Gmail access is currently limited to approved test accounts. You can still use the tracker and view previous recruiting updates." : configuredHint ? "Direct Gmail access is not available on this address." : "Direct Gmail access is not available on this build."}</p>) : null}
    </>}
    {status?.configured && <p className="mt-3 text-xs text-muted">Historical recruiting mail syncs in bounded batches while the dashboard is open, then every 15 minutes. Connections expire within 7 days.</p>}
    {status?.redirectUri && <p className="mt-2 break-all text-xs text-muted">OAuth callback: {status.redirectUri}</p>}
    {status?.configured && <Link prefetch={false} href="/dashboard/settings#background-tracking" className="mt-2 inline-block text-xs text-muted underline">Background tracking settings</Link>}
    {status?.connected && counters && <dl className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3" aria-label="Gmail diagnostics">
      <Diagnostic label="Connected account" value={status.email ?? "Unavailable"} />
      <Diagnostic label="Last successful sync" value={status.lastSuccess ? new Date(status.lastSuccess).toLocaleString() : "Not yet"} />
      <Diagnostic label="Messages scanned" value={String(counters.scanned)} />
      <Diagnostic label="Imported" value={String(counters.imported)} />
      <Diagnostic label="Duplicate" value={String(counters.duplicate)} />
      <Diagnostic label="Ignored" value={String(counters.ignored)} />
      <Diagnostic label="Pending review" value={status.pendingReview === null || status.pendingReview === undefined ? "Unavailable" : String(status.pendingReview)} />
      <Diagnostic label="Failure" value={counters.lastError ?? "None"} />
    </dl>}
    {notice && <p role="status" className="mt-3 text-sm text-ink">{notice}</p>}
  </section>;
}

function Diagnostic({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-lg border border-rule px-3 py-2">
    <dt className="text-muted">{label}</dt>
    <dd className="mt-1 break-all font-medium text-ink">{value}</dd>
  </div>;
}
