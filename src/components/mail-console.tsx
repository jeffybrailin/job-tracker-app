"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { MailRow } from "@/lib/dashboard-data";

type Step = { agent: string; latency_ms: number; confidence: number; summary: string };
type RunResult = {
  steps: Step[];
  application?: { status: string; created: boolean; changed?: boolean } | null;
  error?: string;
};

export function MailConsole({
  events,
  endpoint,
  token,
  gmailConfigured,
  now,
}: {
  events: MailRow[];
  endpoint: string;
  token: string;
  gmailConfigured: boolean;
  now: number;
}) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  async function processEmail() {
    if (pending) return;
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/agents/mail-reader", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, sender, text }),
      });
      const payload = (await response.json()) as RunResult;
      if (!response.ok) throw new Error(payload.error || "Could not read this email.");
      setResult(payload);
      router.refresh();
    } catch (error) {
      setResult({ steps: [], error: error instanceof Error ? error.message : "Could not read this email." });
    } finally {
      setPending(false);
    }
  }

  const linked = new Set(events.map((event) => event.applicationId).filter((id): id is string => Boolean(id)));
  const deadlines = events.filter((event) => event.deadline && new Date(event.deadline).getTime() >= now);
  const review = events.filter((event) => !event.applicationId || event.confidence < 80);

  return (
    <div className="space-y-5">
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <h2 className="text-lg font-semibold text-ink">Gmail</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {gmailConfigured
            ? "Google credentials are present, but this build does not sign in to Gmail. Nothing is being read from an inbox."
            : "Gmail is not connected. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET before an account can be linked. Until then, paste a recruitment email below."}
        </p>
        <p className="mt-2 text-[13px] text-muted">Last successful synchronization: not available.</p>
        <Button type="button" className="mt-4" variant="outline" disabled>
          Connect Gmail
        </Button>
      </section>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Recruitment updates" value={String(events.length)} />
        <Stat label="Applications updated" value={String(linked.size)} />
        <Stat label="Upcoming deadlines" value={String(deadlines.length)} />
        <Stat label="Needs review" value={String(review.length)} />
      </section>
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <h2 className="text-lg font-semibold text-ink">Paste a recruitment email</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          A message updates an application only when it matches one company and one role with high confidence. Anything uncertain stays here for you to read. It does not change a status on its own.
        </p>
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium">Sender
            <input value={sender} onChange={(event) => setSender(event.target.value)} placeholder="recruiting@company.com" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="block text-sm font-medium">Subject
            <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Application update" className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-paper px-3 text-sm" />
          </label>
          <label className="block text-sm font-medium">Email
            <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste the message here" rows={7} className="mt-1 w-full rounded-[9px] border border-rule bg-paper px-3 py-2 text-sm leading-6" />
          </label>
          <Button type="button" loading={pending} disabled={text.trim().length < 20} onClick={processEmail}>
            Import email
          </Button>
          {result?.error ? <p role="alert" className="text-sm text-stale">{result.error}</p> : null}
          {result && !result.error ? (
            <p role="status" className="text-sm text-ink">
              {result.application?.changed
                ? `Application ${result.application.created ? "created" : "updated"}: ${result.application.status}.`
                : "Email saved. No application status was changed."}
            </p>
          ) : null}
        </div>
      </section>
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <h2 className="text-lg font-semibold text-ink">Recruitment updates</h2>
        {events.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No emails have been imported yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-rule">
            {events.map((event) => {
              const uncertain = !event.applicationId || event.confidence < 80;
              return (
                <li key={event.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-ink">{event.company || "Unknown company"}{event.role ? ` · ${event.role}` : ""}</p>
                    <p className="mt-1 text-sm text-muted">{event.action || event.subject}</p>
                  </div>
                  <div className="text-[13px] text-muted sm:text-right">
                    <p>{uncertain ? "Needs review" : event.stage}</p>
                    {event.deadline ? <p>Due {event.deadline.slice(0, 10)}</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="rounded-[10px] border border-rule bg-card p-5">
        <h2 className="text-lg font-semibold text-ink">Advanced setup</h2>
        <p className="mt-1 text-sm text-muted">For someone who already forwards mail with a script. Leave this closed if you only paste emails.</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" aria-expanded={showAdvanced} onClick={() => setShowAdvanced((value) => !value)}>
          {showAdvanced ? "Hide setup" : "Show setup"}
        </Button>
        {showAdvanced ? (
          <div className="mt-4 space-y-3 text-sm">
            <p>Send recruitment messages to this address with the header x-grow-track-token.</p>
            <p className="break-all rounded-[9px] bg-paper px-3 py-2 font-mono text-xs">{endpoint}</p>
            <Button type="button" variant="outline" size="sm" aria-expanded={showSecret} onClick={() => setShowSecret((value) => !value)}>
              {showSecret ? "Hide token" : "Reveal token"}
            </Button>
            {showSecret ? <p className="break-all rounded-[9px] bg-paper px-3 py-2 font-mono text-xs">{token}</p> : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] border border-rule bg-card px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold text-ink">{value}</p>
    </div>
  );
}
