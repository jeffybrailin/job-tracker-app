"use client";

import { useState } from "react";
import { documentMatch, resumeCopy, targetTerms } from "@/lib/ats/tailoring";
import type { ParsedResume, TailoredBullet } from "@/lib/types/database";
import { Button } from "@/components/ui/button";

export function ResumeDraft({ resume, jd, summary, bullets }: {
  resume: ParsedResume; jd: string; summary: string; bullets: TailoredBullet[];
}) {
  const terms = targetTerms(jd);
  const original = resumeCopy(resume, terms);
  const draft = resumeCopy(resume, terms, {summary, bullets});
  const [text, setText] = useState(draft);
  const before = documentMatch(original, terms);
  const current = documentMatch(text, terms);
  function download() {
    const url = URL.createObjectURL(new Blob([text], {type:"text/plain;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "grow-track-resume.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="mt-6 border-t border-rule pt-5">
    <h3 className="text-lg font-bold">Tailored resume</h3>
    <div className="mt-3 grid grid-cols-2 gap-3">
      {([["Original",before.score],["Edited draft",current.score]] as const).map(([label,score]) =>
        <div key={label} className="rounded-xl border border-rule bg-paper p-4">
          <p className="text-xs text-muted">{label} ATS estimate</p>
          <p className="mt-1 text-2xl font-bold">{score === null ? "Unavailable" : score + "/100"}</p>
        </div>)}
    </div>
    <p className="mt-3 text-sm text-muted">JD terms in your draft count for 75 points. Terms in bullet lines count for 25. This estimate cannot predict an employer’s decision.</p>
    <p className="mt-2 text-sm">Matched {current.matched.length} of {terms.length} terms · {current.shown.length} in bullets</p>
    {current.missing.length > 0 && <p className="mt-1 text-sm text-muted">Missing terms · {current.missing.join(", ")}</p>}
    <label className="mt-5 block text-sm font-medium">Review and edit your copy
      <textarea value={text} onChange={e => setText(e.target.value)} rows={17} className="mt-2 w-full rounded-xl border border-rule bg-paper p-4 text-sm leading-6 text-ink"/>
    </label>
    <p className="text-xs text-muted">Add your name and contact details. Verify every claim and any missing sections before applying. Edits stay on this page until you download.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button type="button" disabled={!text.trim()} onClick={download}>Download text resume</Button>
      <Button type="button" variant="outline" onClick={() => setText(draft)}>Reset draft</Button>
      <Button type="button" variant="outline" onClick={() => setText(original)}>Use original text</Button>
    </div>
  </div>;
}
