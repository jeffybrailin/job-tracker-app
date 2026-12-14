import { headers } from "next/headers";
import { Suspense } from "react";
import { MailConsole } from "@/components/mail-console";
import { loadDesk, requireUser } from "@/lib/dashboard-data";
import { mailWebhookToken } from "@/lib/mail/token";

export default function MailAgentsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening mail agents…</p>}>
      <MailAgents />
    </Suspense>
  );
}

async function MailAgents() {
  const { user } = await requireUser();
  const desk = await loadDesk(user.id);
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "localhost:3000";
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  let token = "";
  try {
    token = mailWebhookToken(user.id);
  } catch {
    token = "";
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-muted">Email tracking</p>
      <h1 className="mt-3 max-w-3xl font-display text-3xl font-semibold leading-tight sm:text-4xl tracking-tight">
        Never miss an application update.
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
        Extract the company, classify the stage, then write the card. Paste a letter or load a sample.
        Gemini runs when GEMINI_API_KEY is set. Otherwise the same three steps use the local rules.
      </p>
      <div className="mt-6">
        <MailConsole
          events={desk.mail}
          endpoint={`${proto}://${host}/api/agents/mail-webhook`}
          token={token || "Set SUPABASE_SERVICE_ROLE_KEY to mint a webhook token."}
        />
      </div>
    </div>
  );
}
