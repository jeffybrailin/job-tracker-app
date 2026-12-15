"use client";

import { useState } from "react";
import { useActionState } from "react";
import { saveReferralContact, type ProfileActionState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";

const initial: ProfileActionState = {};

export function ReferralPanel({
  applicationId,
  company,
  draft,
}: {
  applicationId: string | null;
  company: string;
  draft: string;
}) {
  const [state, action, pending] = useActionState(saveReferralContact, initial);
  const [copied, setCopied] = useState(false);
  const companySearch = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(company)}`;
  const peopleSearch = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(company)}`;

  return (
    <section>
      <h2 className="text-base font-semibold text-ink">Referral help</h2>
      <div className="mt-2 space-y-3 text-sm leading-6 text-muted">
        <p>Grow Track does not look up employees, invent names, or promise a referral. The links open LinkedIn so you can search there yourself.</p>
        <p>
          <a className="text-primary" href={companySearch} target="_blank" rel="noreferrer">Company search on LinkedIn</a>
          <span> · </span>
          <a className="text-primary" href={peopleSearch} target="_blank" rel="noreferrer">People search on LinkedIn</a>
        </p>
        <label className="block text-ink">
          Message draft
          <textarea readOnly value={draft} rows={4} className="mt-1 w-full rounded-lg border border-rule bg-card px-3 py-2 text-sm leading-6 text-ink" />
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(draft);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          Copy draft
        </Button>
        {copied ? <p role="status">Copied.</p> : null}
        {applicationId ? (
          <form action={action} className="space-y-2">
            <input type="hidden" name="application_id" value={applicationId} />
            <label className="block text-ink">
              Contact you already know
              <input name="contact" required maxLength={200} autoComplete="off" placeholder="A name you want to remember" className="mt-1 h-10 w-full rounded-lg border border-rule bg-card px-3 text-sm" />
            </label>
            <label className="block text-ink">
              Note
              <input name="note" maxLength={500} autoComplete="off" placeholder="Optional context you typed" className="mt-1 h-10 w-full rounded-lg border border-rule bg-card px-3 text-sm" />
            </label>
            <Button type="submit" size="sm" loading={pending}>Save contact on this application</Button>
            {state.error ? <p role="alert" className="text-stale">{state.error}</p> : null}
            {state.saved ? <p role="status" className="text-ink">{state.message}</p> : null}
          </form>
        ) : (
          <p>Save this opportunity before you store a contact. Nothing is saved until you type it.</p>
        )}
      </div>
    </section>
  );
}
