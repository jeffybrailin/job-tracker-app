export type SessionJwt = { role: "anon" | "authenticated"; sub?: string };

/** Resources whose rows are owned by auth.uid(). This is a fixture predicate, not a hosted policy execution. */
export const OWNED_RESOURCES = [
  "profiles",
  "resume_versions",
  "applications",
  "application_status_events",
  "reminder_deliveries",
  "email_events",
  "saved_opportunities",
] as const;

export type OwnedResource = (typeof OWNED_RESOURCES)[number];

/** Same rule as (select auth.uid()) = user_id for an authenticated JWT. Anon and other users are rejected. */
export function ownsRow(jwt: SessionJwt, row: { userId: string }) {
  return jwt.role === "authenticated" && typeof jwt.sub === "string" && jwt.sub.length > 0 && jwt.sub === row.userId;
}
