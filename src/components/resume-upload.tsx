"use client";

import { ProviderChoice } from "./provider-choice";

import { useId, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import type { ParsedResume } from "@/lib/types/database";
import { resumeFileProblem } from "@/lib/resume/upload-policy";

export function ResumeUpload({ onImported, allowAi = false }: {
  onImported: (resume: ParsedResume) => void;
  allowAi?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [provider, setProvider] = useState("gemini");
  const [ai, setAi] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function choose(next: File | null) {
    if (active.current) return;
    const problem = next ? resumeFileProblem(next) : null;
    setError(problem ?? "");
    setMessage("");
    setFile(problem ? null : next);
  }

  async function upload() {
    if (!file || active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const form = new FormData();
      form.set("file", file);
      if (allowAi && ai) { form.set("ai_consent", "yes"); form.set("ai_provider", provider); }
      const response = await fetch("/api/connectors/resume", { method: "POST", body: form });
      const result = await response.json().catch(() => null) as { error?: string; resume?: ParsedResume; method?: string; provider?: string } | null;
      if (!response.ok || !result?.resume) {
        setError(result?.error ?? "The resume could not be imported. Choose it again or add your details manually.");
        return;
      }
      onImported(result.resume);
      setFile(null);
      if (input.current) input.current.value = "";
      setMessage(result.method === "ai"
        ? `Resume imported with ${result.provider ?? "AI assistance"}. Review the cards before using them.`
        : "Resume imported. Review the extracted cards in Resume Studio.");
    } catch {
      setError("The upload could not reach Grow Track. Try again, or continue without a file.");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-3">
      <label htmlFor={id}
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          choose(event.dataTransfer.files[0] ?? null);
        }}
        className={`relative flex min-w-0 flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition focus-within:ring-2 focus-within:ring-primary ${dragging ? "border-primary bg-surface" : "border-primary/40 bg-primary-soft hover:border-primary"}`}>
        <FileUp aria-hidden size={30} className="text-primary" />
        <span className="text-sm font-semibold wrap-anywhere">{file ? file.name : "Choose a file or drop it here"}</span>
        <span className="text-xs text-muted">PDF or DOCX · Up to 4 MB</span>
        <input ref={input} id={id} aria-label="Resume file" type="file" accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          aria-describedby={id + "-help"} disabled={busy}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onChange={event => {
            choose(event.target.files?.[0] ?? null);
            event.target.value = "";
          }} />
      </label>
      <p id={id + "-help"} className="text-xs leading-5 text-muted">
        Grow Track saves extracted text and keeps the previous version. The original file is discarded.
      </p>
      {allowAi ? <label className="flex items-start gap-2 text-sm text-muted">
        <input type="checkbox" className="mt-1" checked={ai} disabled={busy} onChange={(event) => setAi(event.target.checked)} />
        <span>Allow AI to process the extracted resume text, including contact details.</span>
      </label> : null}
        {allowAi && ai && <ProviderChoice value={provider} change={setProvider} disabled={busy} />}
      <button type="button" className="w-full rounded-xl bg-primary px-4 py-3 hover:brightness-110 text-sm font-medium text-on-primary disabled:opacity-50"
        aria-busy={busy || undefined} disabled={!file || busy} onClick={upload}>{busy ? "Importing resume…" : "Import resume"}</button>
      {message ? <p role="status" className="text-sm text-fresh">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-stale">{error}</p> : null}
    </div>
  );
}
