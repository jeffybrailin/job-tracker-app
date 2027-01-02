"use client";

import { ProviderChoice } from "./provider-choice";

import { useState } from "react";
import { Button } from "@/components/ui/button";

const TASKS = [
  ["explain_job", "Explain a job"],
  ["compare_resume", "Compare resume"],
  ["missing_skills", "Missing skills"],
  ["roadmap", "Learning notes"],
  ["interview", "Practice questions"],
  ["checklist", "Application checklist"],
  ["internships", "Internship notes"],
  ["explain_email", "Explain an email"],
  ["next_actions", "Next step"],
] as const;

type Answer = {
  title: string;
  paragraphs: string[];
  items: string[];
  model?: string;
  wording?: string[] | null;
  discarded?: boolean;
  fallbackReason?: string;
  error?: string;
};

export function CopilotPanel({ jobs }: { jobs: { id: string; title: string; company: string }[] }) {
  const [task, setTask] = useState<(typeof TASKS)[number][0]>("explain_job");
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [provider, setProvider] = useState("gemini");
  const [assist, setAssist] = useState(false);
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);

  async function ask() {
    if (pending) return;
    setAnswer(null);
    setPending(true);
    try {
      const response = await fetch("/api/agents/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task, job_id: jobId || null, description, email, ai_consent: assist, ai_provider: provider }),
      });
      const body = (await response.json()) as Answer;
      setAnswer(body);
    } catch {
      setAnswer({ title: "Career copilot", paragraphs: [], items: [], error: "The request did not finish. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
        <label className="block text-sm">Task
          <select value={task} onChange={(event) => setTask(event.target.value as (typeof TASKS)[number][0])} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-card px-2 text-sm">
            {TASKS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">Stored role
          <select value={jobId} onChange={(event) => setJobId(event.target.value)} className="mt-1 h-10 w-full rounded-[9px] border border-rule bg-card px-2 text-sm">
            <option value="">None</option>
            {jobs.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}
          </select>
        </label>
        {task === "explain_email" ? (
          <label className="block text-sm">Email text
            <textarea value={email} onChange={(event) => setEmail(event.target.value)} rows={8} className="mt-1 w-full rounded-[9px] border border-rule bg-card px-3 py-2 text-sm" />
          </label>
        ) : (
          <label className="block text-sm">Extra description
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={8} className="mt-1 w-full rounded-[9px] border border-rule bg-card px-3 py-2 text-sm" />
          </label>
        )}
        <label className="flex items-start gap-2 text-sm text-muted">
          <input type="checkbox" className="mt-1" checked={assist} onChange={(event) => setAssist(event.target.checked)} />
          <span>Allow AI to rephrase my career notes, which may contain personal details.</span>
        </label>
        {assist && <ProviderChoice value={provider} change={setProvider} disabled={pending} />}
        <Button type="submit" loading={pending}>Ask</Button>
      </form>
      <section aria-live="polite">
        {answer?.error ? <p role="alert" className="text-sm text-stale">{answer.error}</p> : null}
        {answer && !answer.error ? (
          <div className="text-sm leading-6">
            <h2 className="text-lg font-semibold text-ink">{answer.title}</h2>
            {answer.paragraphs.map((paragraph) => <p key={paragraph} className="mt-2">{paragraph}</p>)}
            {answer.items.length > 0 ? <ul className="mt-3 list-disc space-y-1 pl-5">{answer.items.map((item) => <li key={item}>{item}</li>)}</ul> : null}
            {answer.wording && answer.wording.length > 0 ? (
              <div className="mt-4">
                <h3 className="font-semibold">Model wording</h3>
                {answer.wording.map((paragraph) => <p key={paragraph} className="mt-2">{paragraph}</p>)}
              </div>
            ) : null}
            <p className="mt-3 text-[13px] text-muted">
              Source: {answer.model ?? "local"}.{answer.discarded ? " " + (answer.fallbackReason ?? "AI wording unavailable.") : ""}
            </p>
          </div>
        ) : <p className="text-sm text-muted">The answer uses your stored resume, the selected listing, or the text you paste. It does not submit an application.</p>}
      </section>
    </div>
  );
}
