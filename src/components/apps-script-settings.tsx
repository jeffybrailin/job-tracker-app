"use client";

import { MailTiming } from "@/components/mail-timing";
import type { mailTiming } from "@/lib/mail/rounds";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmMailReview } from "@/app/dashboard/actions";
import { generateMailIntegration, revokeMailIntegration } from "@/app/dashboard/mail-integration-actions";

type PendingUpdate = {
  id: string;
  subject: string;
  company: string;
  role: string;
  proposedStatus: string;
  category: string;
  listings?: { company: string; title: string; location: string; applyUrl: string; publishedAt: string; source: string }[];
  timing: ReturnType<typeof mailTiming>;
};

type OwnedApplication = {
  id: string;
  label: string;
};

export function AppsScriptSettings({
  origin,
  credentialActive,
  lastSuccess,
  lastTest,
  pending,
  applications,
  storedCount,
  reviewCount,
  storageReady,
}: {
  origin: string;
  credentialActive: boolean;
  lastSuccess: string | null;
  lastTest: string | null;
  pending: PendingUpdate[];
  applications: OwnedApplication[];
  storedCount: number;
  reviewCount: number;
  storageReady: boolean;
}) {
  const router = useRouter();
  const [credential, setCredential] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pendingAction, setPendingAction] = useState<"generate" | "revoke" | null>(null);
  const [copied, setCopied] = useState("");
  const endpoint = `${origin}/api/agents/mail-ingest`;
  const steps = installationSteps(endpoint);

  async function generate() {
    if (pendingAction) return;
    setPendingAction("generate");
    setError("");
    try {
      const result = await generateMailIntegration();
      if (result.error || !result.credential) {
        setError(result.error || "The credential could not be created.");
        return;
      }
      setCredential(result.credential);
      router.refresh();
    } finally {
      setPendingAction(null);
    }
  }

  async function revoke() {
    if (pendingAction) return;
    if (!window.confirm("Revoke the Apps Script credential? The installed script will stop being accepted.")) return;
    setPendingAction("revoke");
    setError("");
    try {
      const result = await revokeMailIntegration();
      if (result.error) {
        setError(result.error);
        return;
      }
      setCredential(null);
      router.refresh();
    } finally {
      setPendingAction(null);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied("");
      setError("Copy failed. Select the text and copy it manually.");
    }
  }

  return (
    <section id="background-tracking">
      <h2 className="text-lg font-semibold">Background tracking (Apps Script)</h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        Optional and free. The script runs in your Google account, reads recruiting mail only, and sends a short subject and snippet.
        This is separate from direct Gmail authorization. A credential by itself does not verify a mailbox sync.
      </p>
      {!storageReady ? <p className="mt-2 text-sm text-warn">Recruitment email storage is not ready yet.</p> : null}
      <div className="mt-3 space-y-2 text-sm">
        <p>{credentialActive || credential ? "An integration credential is active." : "No integration credential is active."}</p>
        {lastTest ? <p>A signed test reached Grow Track at {lastTest}. That test does not read Gmail.</p> : null}
        {lastSuccess ? (
          <p>Last successful synchronization: {lastSuccess}.</p>
        ) : (
          <p>No successful background mailbox sync recorded yet.</p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={generate} disabled={!storageReady || pendingAction !== null} className="h-9 bg-primary px-3 text-sm text-on-primary disabled:opacity-60">
          {pendingAction === "generate" ? "Generating…" : "Generate integration credential"}
        </button>
        <button type="button" onClick={() => copy(steps, "steps")} className="h-9 border border-rule px-3 text-sm">
          Copy installation instructions
        </button>
        {credentialActive || credential ? (
          <button type="button" onClick={revoke} disabled={pendingAction !== null} className="h-9 px-3 text-sm text-stale">
            {pendingAction === "revoke" ? "Revoking…" : "Disconnect and revoke"}
          </button>
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-stale">{error}</p> : null}
      {copied === "steps" ? <p className="mt-2 text-sm text-muted">Installation instructions copied.</p> : null}
      {credential ? (
        <div className="mt-4 space-y-2">
          <p className="text-sm text-warn">Copy this credential into Apps Script now. It will not be shown again. Do not send it in email or commit it.</p>
          <textarea readOnly value={credential} rows={3} className="w-full border border-rule bg-paper px-3 py-2 font-mono text-xs" />
          <button type="button" onClick={() => copy(credential, "credential")} className="h-9 border border-rule px-3 text-sm">
            Copy credential
          </button>
          {copied === "credential" ? <p className="text-sm text-muted">Credential copied.</p> : null}
        </div>
      ) : null}
      <div className="mt-4">
        <h3 className="text-sm font-semibold">Synchronization</h3>
        <p className="mt-2 text-sm text-muted">Incoming recruitment tracking has stored {storedCount} message {storedCount === 1 ? "record" : "records"}. {reviewCount} {reviewCount === 1 ? "is" : "are"} awaiting review. Message text is not shown here.</p>
        <p className="mt-1 text-sm text-muted">Outgoing reminder delivery is separate and does not use this mailbox credential.</p>
      </div>
      <div className="mt-4">
        <h3 className="text-sm font-semibold">Private job alerts</h3>
        <p className="mt-2 text-sm text-muted">Alerts extracted from your mailbox stay on your account. They are not added to the shared catalog and they do not mark a job as applied.</p>
        {pending.filter((item) => item.category === "job_alert").length === 0 ? (
          <p className="mt-2 text-sm text-muted">No job alerts are saved from this mailbox.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rule border border-rule">
            {pending.filter((item) => item.category === "job_alert").map((item) => (
              <li key={item.id} className="px-3 py-3 text-sm">
                <p className="text-ink">{item.subject}</p>
                <p className="text-[13px] text-muted">{item.proposedStatus}</p>
                {(item.listings ?? []).map((listing) => (
                  <p key={listing.applyUrl || listing.title} className="mt-1 text-[13px] text-muted">
                    {[listing.title, listing.company, listing.location].filter(Boolean).join(" · ") || "Listing details were not stated"}
                    {listing.publishedAt ? ` · Posted ${listing.publishedAt}` : ""}
                    {listing.source ? ` · ${listing.source}` : ""}
                    {listing.applyUrl ? <> · <a className="underline" href={listing.applyUrl} target="_blank" rel="noopener noreferrer">Original posting</a></> : null}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-4">
        <h3 className="text-sm font-semibold">Review pending updates</h3>
        {pending.filter((item) => item.category !== "job_alert").length === 0 ? (
          <p className="mt-2 text-sm text-muted">No Apps Script updates are waiting for review.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rule border border-rule">
            {pending.filter((item) => item.category !== "job_alert").map((item) => (
              <li key={item.id} className="px-3 py-3 text-sm">
                <p className="text-ink">{item.company}</p>
                <p className="text-[13px] text-muted">{item.role}</p>
                <p className="text-[13px] text-muted">Proposed status: {item.proposedStatus}</p>
                <MailTiming timing={item.timing} />
                {applications.length === 0 ? (
                  <p className="mt-2 text-[13px] text-muted">Save an application before confirming a match. This does not create one.</p>
                ) : (
                  <form action={confirmMailReview} className="mt-2 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="event_id" value={item.id} />
                    <label className="text-[13px]">
                      <span className="sr-only">Application for {item.company}</span>
                      <select name="application_id" required className="h-9 max-w-full border border-rule bg-paper px-2 text-sm">
                        <option value="">Choose your application</option>
                        {applications.map((application) => (
                          <option key={application.id} value={application.id}>{application.label}</option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" className="h-9 bg-primary px-3 text-sm text-on-primary">Confirm match</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function installationSteps(endpoint: string) {
  return [
    "1. Open https://script.google.com and create a blank project.",
    "2. Paste integrations/google-apps-script/Code.gs into Code.gs.",
    "3. Show the manifest and paste integrations/google-apps-script/appsscript.json.",
    "4. In Grow Track Settings, generate an integration credential.",
    "5. In Apps Script, open install(), replace the two placeholders, and run install.",
    `   Endpoint: ${endpoint}`,
    "6. Approve view-only Gmail access. Stop if Google asks to send, delete, or change mail.",
    "7. Run testConnection. Then create a Gmail label named GrowTrack, or leave recruiting subjects to the keyword search.",
    "8. Run syncRecruitingMail once. Settings shows a last successful synchronization only after that run.",
    "9. Delete the credential from install() after it is stored. The 15-minute trigger is already installed. Do not run install() again.",
    "10. For a protected preview only, an existing Script Property or User Property named VERCEL_BYPASS_SECRET is read. setPreviewBypass still stores GROW_TRACK_VERCEL_BYPASS. Do not run install() again. The header is sent only to the preview hosts listed in Code.gs.",
    "11. Production https://grow-track-go.vercel.app/api/agents/mail-ingest does not use that bypass. pause() skips work. disconnect() removes the trigger and asks Grow Track to revoke the credential.",
  ].join("\n");
}
