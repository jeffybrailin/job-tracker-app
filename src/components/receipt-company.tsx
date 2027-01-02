"use client";

import { useActionState } from "react";
import { saveReceiptCompany } from "@/app/dashboard/mail-agents/company-action";

export function ReceiptCompany({id}:{id:string}) {
  const [error, submit, pending] = useActionState(saveReceiptCompany, "");
  return <details className="mt-2 text-sm">
    <summary className="cursor-pointer font-medium text-primary">Add company name</summary>
    <form action={submit} className="mt-2 flex flex-wrap gap-2">
      <input type="hidden" name="id" value={id}/>
      <input name="company" aria-label="Company name" required maxLength={80} placeholder="Company name" className="min-w-0 max-w-full rounded border border-rule bg-paper px-3 py-2 text-ink"/>
      <button disabled={pending} className="rounded bg-primary px-3 py-2 text-on-primary">{pending?"Saving…":"Save"}</button>
    </form>
    <p className="mt-1 text-xs text-muted">Only this email changes. Application status stays the same.</p>
    {error && <p role="alert" className="text-warn">{error}</p>}
  </details>;
}
