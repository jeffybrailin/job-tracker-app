import { healthSummary } from "@/lib/health";

const tones = {
  verified: "text-fresh",
  closing: "text-warn",
  expired: "text-stale",
  warning: "text-warn",
  neutral: "text-muted",
};

export function HealthMark({
  availability,
  linkHealth,
  checkedAt,
  evidence,
  deadline,
  now,
  listingStatus = null,
}: {
  availability: string | null;
  linkHealth: string | null;
  checkedAt: string | null;
  evidence: string | null;
  deadline: string | null;
  now: number;
  listingStatus?: string | null;
}) {
  const summary = healthSummary({ availability, linkHealth, checkedAt, evidence, deadline, now, listingStatus });
  if (!summary) {
    return null;
  }
  return (
    <span title={summary.detail} className={`font-mono text-[11px] ${tones[summary.tone]}`}>
      {summary.label}
    </span>
  );
}
