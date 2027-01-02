import type { mailTiming } from "@/lib/mail/rounds";

export function MailTiming({ timing }: { timing: ReturnType<typeof mailTiming> }) {
  return <div className="mt-2 space-y-1 text-xs leading-5 text-muted">
    {timing.schedule && <p className="text-sm font-medium text-ink">{timing.schedule}</p>}
    <p>Email received · {timing.received ?? "Unavailable"}</p>
    <p>Imported into Grow Track · {timing.imported ?? "Unavailable"}</p>
  </div>;
}
