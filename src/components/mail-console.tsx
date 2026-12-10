"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MAIL_SAMPLES } from "@/lib/mail/samples";
import type { MailRow } from "@/lib/dashboard-data";

type Step = {
  agent: string;
  latency_ms: number;
  confidence: number;
  summary: string;
};

type RunResult = {
  steps: Step[];
  application?: { status: string; created: boolean };
  error?: string;
};

export function MailConsole({
  events,
  endpoint,
  token,
}: {
  events: MailRow[];
  endpoint: string;
  token: string;
}) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [drawer, setDrawer] = useState(false);

  async function run(sample?: (typeof MAIL_SAMPLES)[number]) {
    const payload = sample
      ? { subject: sample.subject, sender: sample.sender, text: sample.text }
      : { subject, sender, text };
    if (sample) {
      setSubject(sample.subject);
      setSender(sample.sender);
      setText(sample.text);
    }
    setPending(true);
    setResult(null);
    const response = await fetch("/api/agents/mail-reader", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as RunResult & { error?: string };
    setPending(false);
    if (!response.ok) {
      setResult({ steps: [], error: body.error ?? "The agents stopped." });
      return;
    }
    setResult(body);
    router.refresh();
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]">
      <section className="border border-rule bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-3xl tracking-tight">Ingestion</h2>
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="border border-rule px-3 py-1.5 text-sm text-ink"
          >
            Webhook setup
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {MAIL_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={pending}
              onClick={() => run(sample)}
              className="border border-rule px-2 py-1 font-mono text-[0.68rem] text-ink hover:border-ink disabled:opacity-50"
            >
              {sample.label}
            </button>
          ))}
        </div>
        <label className="mt-4 block text-sm">
          Subject
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            className="mt-1 w-full border border-rule px-2 py-2 text-sm"
          />
        </label>
        <label className="mt-3 block text-sm">
          Sender
          <input
            value={sender}
            onChange={(event) => setSender(event.target.value)}
            className="mt-1 w-full border border-rule px-2 py-2 text-sm"
          />
        </label>
        <label className="mt-3 block text-sm">
          Email
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={10}
            className="mt-1 w-full border border-rule px-2 py-2 text-sm leading-6"
          />
        </label>
        <button
          type="button"
          disabled={pending || text.trim().length < 20}
          onClick={() => run()}
          className="mt-4 bg-ink px-4 py-2 text-sm text-paper disabled:opacity-50"
        >
          {pending ? "Agents running…" : "Run the three agents"}
        </button>
        {result?.error ? <p className="mt-3 text-sm text-stale">{result.error}</p> : null}
        {result?.application ? (
          <p className="mt-3 font-mono text-xs text-fresh">
            Pipeline {result.application.created ? "created" : "updated"} · {result.application.status}
          </p>
        ) : null}
      </section>
      <section className="border border-rule bg-card p-5">
        <h2 className="font-display text-3xl tracking-tight">Agent pipeline</h2>
        <ol className="mt-4 divide-y divide-rule border border-rule">
          {["Extractor", "Classifier", "Pipeline Sync"].map((name, index) => {
            const step = result?.steps[index];
            return (
              <li key={name} className="px-3 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm text-ink">
                    {index + 1}. {name}
                  </p>
                  <p className="font-mono text-[0.68rem] text-muted">
                    {step ? `${step.latency_ms}ms · ${step.confidence}` : "waiting"}
                  </p>
                </div>
                <p className="mt-1 text-xs text-muted">{step?.summary ?? "Idle"}</p>
              </li>
            );
          })}
        </ol>
        <h3 className="mt-8 font-display text-2xl tracking-tight">Intelligence feed</h3>
        <ul className="mt-3 divide-y divide-rule border border-rule">
          {events.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted">Parsed mail will list here.</li>
          ) : (
            events.map((event) => (
              <li key={event.id} className="px-3 py-3">
                <p className="text-sm text-ink">
                  {event.company}
                  {event.role ? ` · ${event.role}` : ""}
                </p>
                <p className="mt-1 font-mono text-[0.68rem] text-muted">
                  {event.stage} · {event.confidence}
                  {event.deadline ? ` · due ${event.deadline.slice(0, 16).replace("T", " ")}` : ""}
                </p>
                <p className="mt-1 text-xs text-muted">{event.action || event.subject}</p>
              </li>
            ))
          )}
        </ul>
      </section>
      {drawer ? (
        <div className="fixed inset-0 z-30 flex justify-end">
          <button type="button" aria-label="Close webhook setup" className="absolute inset-0 bg-ink/25" onClick={() => setDrawer(false)} />
          <aside className="relative h-full w-full max-w-lg overflow-auto border-l border-rule bg-card p-6">
            <h2 className="font-display text-3xl tracking-tight">Gmail forwarding</h2>
            <p className="mt-3 text-sm leading-6 text-muted">
              Zero-cost path: a Google Apps Script time trigger posts new mail to your personal webhook.
              The token is a capability for your account. Keep it in the script, not in a shared doc.
            </p>
            <p className="mt-4 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">Endpoint</p>
            <p className="mt-1 break-all font-mono text-xs text-ink">{endpoint}</p>
            <p className="mt-4 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-muted">Header x-grow-track-token</p>
            <p className="mt-1 break-all font-mono text-xs text-ink">{token}</p>
            <pre className="mt-4 overflow-auto border border-rule bg-paper p-3 font-mono text-[0.68rem] leading-5 text-ink">{`function postToGrowTrack() {
  const threads = GmailApp.search("newer_than:1d", 0, 5);
  threads.forEach((thread) => {
    const message = thread.getMessages().pop();
    UrlFetchApp.fetch("${endpoint}", {
      method: "post",
      contentType: "application/json",
      headers: { "x-grow-track-token": "${token}" },
      payload: JSON.stringify({
        sender: message.getFrom(),
        subject: message.getSubject(),
        text: message.getPlainBody().slice(0, 8000)
      })
    });
  });
}`}</pre>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
