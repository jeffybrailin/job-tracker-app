"use client";

import Link from "next/link";
import { useState } from "react";
import { DELETE_CONFIRMATION } from "@/lib/account-deletion";

export function AccountDeletion() {
  const [value,setValue] = useState("");
  const [pending,setPending] = useState(false);
  const [error,setError] = useState("");
  const [deleted,setDeleted] = useState(false);
  return deleted ? <p role="status" className="mt-4 text-sm">Account deleted. <Link href="/" className="underline">Return to sign-in</Link>. If you used Gmail, revoke the app from your Google account and remove any script trigger.</p> : <details className="mt-4 border-t border-rule pt-4">
    <summary className="cursor-pointer text-sm font-medium text-stale">Delete my account</summary>
    <p className="mt-3 text-sm leading-6 text-muted">This permanently deletes your Grow Track profile, applications, history, resume information, reminders and recruitment records. It does not delete Gmail messages or employer applications. Download your data first. Disconnect Gmail, remove any Apps Script trigger, then sign out and back in before deleting.</p>
    <form className="mt-3 space-y-3" onSubmit={async event => {
      event.preventDefault(); if (value!==DELETE_CONFIRMATION||pending) return;
      setPending(true); setError("");
      try {
        const response=await fetch("/api/account/delete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmation:value})});
        const result=await response.json();
        if(!response.ok||result.deleted!==true) setError(result.error||"Deletion could not be confirmed.");
        else setDeleted(true);
      } catch { setError("Deletion could not be confirmed. Check your account before retrying."); }
      finally { setPending(false); }
    }}>
      <label className="block text-sm">Type {DELETE_CONFIRMATION}
        <input value={value} onChange={event=>setValue(event.target.value)} autoComplete="off" className="mt-1 block h-10 w-full border border-rule bg-paper px-3 text-sm" />
      </label>
      <button disabled={pending||value!==DELETE_CONFIRMATION} className="h-9 border border-stale px-3 text-sm font-medium text-stale disabled:opacity-50" type="submit">{pending?"Deleting…":"Permanently delete account"}</button>
      {error&&<p role="alert" className="text-sm text-stale">{error}</p>}
    </form>
  </details>;
}
