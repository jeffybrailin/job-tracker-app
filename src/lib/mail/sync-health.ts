/** A successful signed sync can contain zero messages. Freshness does not prove any application was found. */
export function backgroundSyncFreshness(lastSuccess: string | null | undefined, now: number) {
  if (!lastSuccess) return "never" as const;
  const last = Date.parse(lastSuccess);
  if (!Number.isFinite(last) || last > now + 60_000) return "stale" as const;
  return now - last <= 45 * 60_000 ? "recent" as const : "stale" as const;
}
