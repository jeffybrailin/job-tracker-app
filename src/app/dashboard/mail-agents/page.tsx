import { headers } from "next/headers";
import { Suspense } from "react";
import { MailConsole } from "@/components/mail-console";
import { PageHeader } from "@/components/page-header";
import { loadDesk, requestTime, requireUser } from "@/lib/dashboard-data";
import { mailWebhookToken } from "@/lib/mail/token";

export default function MailAgentsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted">Opening email tracking…</p>}>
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
      <PageHeader
        title="Email tracking"
        description="See whether Gmail is connected, then paste a recruitment email when you want Grow Track to read it."
      />
      <div className="mt-6">
        <MailConsole
          events={desk.mail}
          endpoint={`${proto}://${host}/api/agents/mail-webhook`}
          token={token || "Set SUPABASE_SERVICE_ROLE_KEY to mint a webhook token."}
          gmailConfigured={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
          now={await requestTime()}
        />
      </div>
    </div>
  );
}
