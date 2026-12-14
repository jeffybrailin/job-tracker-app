"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GrowIcon } from "@/components/grow-icon";
import type { MailRow } from "@/lib/dashboard-data";

type Step = { agent: string; latency_ms: number; confidence: number; summary: string };
type RunResult = { steps: Step[]; application?: { status: string; created: boolean }; error?: string };

export function MailConsole({
  events, endpoint, token,
}: {
  events: MailRow[]; endpoint: string; token: string;
}) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  async function processEmail() {
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/agents/mail-reader", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, sender, text }),
      });
      const payload = (await response.json()) as RunResult;
      if (!response.ok) throw new Error(payload.error || "Could not analyze this email.");
      setResult(payload);
      router.refresh();
    } catch (error) {
      setResult({ steps: [], error: error instanceof Error ? error.message : "Could not analyze this email." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-rule bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-primary-soft p-3 text-primary"><GrowIcon name="mail" size={24} /></span>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-semibold">Track applications from email</h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Grow Track can read recruitment updates you choose to send and connect them with your applications.
              </p>
            </div>
          </div>
          <div className="mt-5 rounded-xl border border-rule bg-paper p-4">
            <p className="text-sm font-semibold">Get started in 2 steps</p>
            <ol className="mt-3 space-y-3 text-sm text-muted">
              <li className="flex gap-3"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">1</span><span>Copy a recruitment email from your inbox, including its sender and subject.</span></li>
              <li className="flex gap-3"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">2</span><span>Paste it below and select <strong className="text-ink">Analyze email</strong>. We’ll extract the company, stage, and next steps.</span></li>
            </ol>
          </div>
          <button type="button" onClick={() => setShowManual((value) => !value)} aria-expanded={showManual} className="mt-4 flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90">
            <GrowIcon name="mail" size={18} /> {showManual ? "Hide email form" : "Analyze a recruitment email"}
          </button>
          {showManual && (
            <div className="mt-5 space-y-4 border-t border-rule pt-5">
              <label className="block text-sm font-medium">Sender email
                <input value={sender} onChange={(event) => setSender(event.target.value)} placeholder="recruiting@company.com" className="mt-2 w-full rounded-xl border border-rule bg-paper px-4 py-3 text-sm text-ink outline-none focus:border-primary" />
              </label>
              <label className="block text-sm font-medium">Subject
                <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Application update" className="mt-2 w-full rounded-xl border border-rule bg-paper px-4 py-3 text-sm text-ink outline-none focus:border-primary" />
              </label>
              <label className="block text-sm font-medium">Email contents
                <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste the recruitment email here…" rows={7} className="mt-2 w-full rounded-xl border border-rule bg-paper px-4 py-3 text-sm leading-6 text-ink outline-none focus:border-primary" />
              </label>
              <p className="text-xs text-muted">Processing a message can create or update an application. Review the sender and content first.</p>
              <button type="button" disabled={pending || text.trim().length < 20} onClick={processEmail} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
                {pending ? "Analyzing…" : "Analyze email"}
              </button>
              {result?.error && <p role="alert" className="text-sm text-stale">{result.error}</p>}
              {result?.application && <p role="status" className="flex items-center gap-2 text-sm text-fresh"><GrowIcon name="check" size={18} /> Application {result.application.created ? "created" : "updated"}: {result.application.status}</p>}
              {result?.steps?.length ? (
                <details className="rounded-xl border border-rule p-3">
                  <summary className="cursor-pointer text-sm font-medium">View analysis details</summary>
                  <ul className="mt-3 space-y-2 text-xs text-muted">
                    {result.steps.map((step, index) => <li key={index}>{step.agent}: {step.summary}</li>)}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-rule bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-2 text-primary"><GrowIcon name="shield" /><span className="text-xs font-bold uppercase tracking-wide">Connection status</span></div>
          <h2 className="mt-3 font-display text-xl font-semibold">Automatic tracking setup</h2>
          <p className="mt-2 text-sm leading-6 text-muted">Automatic updates currently require configuring Gmail forwarding through an Apps Script webhook. A direct one-click Gmail connection is not yet available.</p>
          <div className="mt-4 rounded-xl bg-primary-soft p-4 text-sm text-ink">
            <p className="font-semibold">Want automatic updates?</p>
            <p className="mt-1 text-sm text-muted">Open advanced setup to connect your existing Gmail automation. Until configured, paste emails manually.</p>
          </div>
          <button type="button" onClick={() => setShowAdvanced((value) => !value)} aria-expanded={showAdvanced} className="mt-4 min-h-11 w-full rounded-xl border border-rule bg-card px-4 text-sm font-semibold hover:bg-paper">
            {showAdvanced ? "Hide advanced setup" : "Show advanced email setup"}
          </button>
          {showAdvanced && (
            <div className="mt-4 space-y-3 break-words border-t border-rule pt-4 text-sm">
              <p className="font-medium">1. Create a Google Apps Script in your Gmail account.</p>
              <p className="text-muted">2. Configure a scheduled trigger to send only relevant recruitment messages to this endpoint.</p>
              <div className="rounded-lg bg-paper p-3 font-mono text-xs break-all">{endpoint}</div>
              <p className="text-muted">3. Include the secret in the x-grow-track-token request header. Store it in Script Properties; do not share it.</p>
              <button type="button" onClick={() => setShowSecret((value) => !value)} aria-expanded={showSecret} className="rounded-lg border border-rule px-3 py-2 text-xs font-semibold hover:bg-paper">{showSecret ? "Hide secret" : "Reveal webhook secret"}</button>
              {showSecret && <p className="rounded-lg bg-paper p-3 font-mono text-xs break-all">{token}</p>}
              <p className="text-xs text-muted">Setup requires technical configuration. A successful sync is only confirmed after an actual webhook request is processed.</p>
            </div>
          )}
        </div>
      </section>
      <section className="rounded-2xl border border-rule bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Recent recruitment updates</h2>
            <p className="mt-1 text-sm text-muted">Applications, interviews and other messages analyzed by Grow Track.</p>
          </div>
          <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">{events.length} recent</span>
        </div>
        {events.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-rule bg-paper px-4 py-10 text-center">
            <GrowIcon name="mail" size={28} className="mx-auto text-primary" />
            <p className="mt-3 text-sm font-semibold">No recruitment updates yet</p>
            <p className="mt-1 text-sm text-muted">Analyze your first email to start tracking application activity.</p>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-rule">
            {events.map((event) => (
              <li key={event.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold">{event.company || "Unknown company"}{event.role ? ` · ${event.role}` : ""}</p>
                  <p className="mt-1 text-sm text-muted">{event.action || event.subject}</p>
                </div>
                <div className="shrink-0 text-left sm:text-right">
                  <span className="inline-flex rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">{event.stage}</span>
                  {event.deadline && <p className="mt-2 text-xs text-muted">Due: {event.deadline.slice(0, 10)}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
