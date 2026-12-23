"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateMailIntegration, revokeMailIntegration } from "@/app/dashboard/mail-integration-actions";

type PendingUpdate = {
  id: string;
  subject: string;
  company: string;
  category: string;
  createdAt: string;
};

export function AppsScriptSettings({
  origin,
  credentialActive,
  lastSuccess,
  lastTest,
  pending,
  storageReady,
}: {
  origin: string;
  credentialActive: boolean;
  lastSuccess: string | null;
  lastTest: string | null;
  pending: PendingUpdate[];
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
    <section>
      <h2 className="text-lg font-semibold">Recruitment email (Apps Script)</h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        Optional and free. The script runs in your Google account, reads recruiting mail only, and sends a short subject and snippet.
        Gmail OAuth is not connected. A credential by itself does not connect Gmail.
      </p>
      {!storageReady ? <p className="mt-2 text-sm text-warn">Recruitment email storage is not ready yet.</p> : null}
      <div className="mt-3 space-y-2 text-sm">
        <p>{credentialActive || credential ? "An integration credential is active." : "No integration credential is active."}</p>
        {lastTest ? <p>A signed test reached Grow Track at {lastTest}. That test does not read Gmail.</p> : null}
        {lastSuccess ? (
          <p>Last successful synchronization: {lastSuccess}.</p>
        ) : (
          <p>No authorized mailbox sync has succeeded, so Gmail is not connected.</p>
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
        <h3 className="text-sm font-semibold">Review pending updates</h3>
        {pending.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No Apps Script updates are waiting for review.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rule border border-rule">
            {pending.map((item) => (
              <li key={item.id} className="px-3 py-2 text-sm">
                <p className="text-ink">{item.company} · {item.subject}</p>
                <p className="text-[13px] text-muted">{item.category} · {item.createdAt} · Needs a manual match</p>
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
    "10. For a protected preview only, run setPreviewBypass with the Vercel automation secret, then delete that call. It is stored in Script Properties and is sent only to the preview hosts listed in Code.gs.",
    "11. Production https://grow-track-go.vercel.app/api/agents/mail-ingest does not use that bypass. pause() skips work. disconnect() removes the trigger and asks Grow Track to revoke the credential.",
  ].join("\n");
}
