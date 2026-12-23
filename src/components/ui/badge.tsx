import { statusLabel } from "@/lib/application-status";
import type { ApplicationStatus } from "@/lib/types/database";

const tones: Record<ApplicationStatus, string> = {
  saved: "bg-surface text-ink",
  started: "bg-primary-soft text-primary",
  applied: "bg-primary-soft text-primary",
  assessment: "bg-warn/15 text-warn",
  interview: "bg-warn/15 text-warn",
  offer: "bg-fresh/15 text-fresh",
  rejected: "bg-stale/15 text-stale",
  withdrawn: "bg-surface text-muted",
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium ${tones[status]}`}>
      {statusLabel(status)}
    </span>
  );
}
