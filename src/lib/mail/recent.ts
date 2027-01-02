type MailOrderRow = {
  id: string;
  created_at: string;
  agent_trace_json?: { received_at?: unknown } | null;
};

// Ingested Gmail timestamps are normalized to ISO UTC; manual and legacy
// events have no received_at. Never rank a historical backfill by insert time.
export function mailReceivedAt(row: MailOrderRow): string {
  const received = row.agent_trace_json?.received_at;
  return typeof received === "string" && Number.isFinite(Date.parse(received))
    ? new Date(received).toISOString()
    : row.created_at;
}

// Merge two bounded, owner-scoped reads: one ordered by Gmail receipt time,
// the other by creation time for manual and legacy events without a timestamp. Deduplicate before
// ranking so a row returned by both reads is displayed once.
export function mergeRecentMail<T extends MailOrderRow>(received: T[], created: T[], limit: number): T[] {
  return [...new Map([...received, ...created].map(row => [row.id, row])).values()]
    .sort((a, b) => Date.parse(mailReceivedAt(b)) - Date.parse(mailReceivedAt(a)) || b.id.localeCompare(a.id))
    .slice(0, limit);
}
