"use client";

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
  const [ai, setAi] = useState(false);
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
      if (allowAi && ai) form.set("ai_consent", "yes");
      const response = await fetch("/api/connectors/resume", { method: "POST", body: form });
      const result = await response.json().catch(() => null) as { error?: string; resume?: ParsedResume; method?: string } | null;
      if (!response.ok || !result?.resume) {
        setError(result?.error ?? "The resume could not be imported. Choose it again or add your details manually.");
        return;
      }
      onImported(result.resume);
      setFile(null);
      if (input.current) input.current.value = "";
      setMessage(result.method === "ai"
        ? "Resume imported with AI assistance. Review the cards before using them."
        : "Resume imported. Review the extracted cards in Resume Studio.");
    } catch {
      setError("The upload could not reach Grow Track. Try again, or continue without a file.");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-rule bg-card p-4">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium text-ink">
        <FileUp aria-hidden="true" size={17} /> Resume file
      </label>
      <input ref={input} id={id} type="file" accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        aria-describedby={id + "-help"} disabled={busy}
        className="block max-w-full text-sm text-ink file:mr-2 file:rounded-md file:border-0 file:bg-surface file:px-3 file:py-2"
        onChange={(event) => choose(event.target.files?.[0] ?? null)} />
      <p id={id + "-help"} className="text-sm leading-5 text-muted">
        PDF or DOCX up to 4 MB. An earlier extracted copy is kept. The original file is not stored.
      </p>
      {allowAi ? <label className="flex items-start gap-2 text-sm text-muted">
        <input type="checkbox" className="mt-1" checked={ai} disabled={busy} onChange={(event) => setAi(event.target.checked)} />
        <span>Optional: send extracted text to the configured AI provider (Gemini or Groq). Leave unchecked to import on the Grow Track server only.</span>
      </label> : null}
      <button type="button" className="w-fit rounded-md bg-primary px-3 py-2 text-sm font-medium text-on-primary disabled:opacity-50"
        disabled={!file || busy} onClick={upload}>{busy ? "Importing resume…" : "Import resume"}</button>
      {message ? <p role="status" className="text-sm text-fresh">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-stale">{error}</p> : null}
    </div>
  );
}
