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

/** Missing or expired claims have no subject, so dashboard routes return home. */
export function sessionGate(input: { configured: boolean; signedIn: boolean; pathname: string }): "next" | "/" | "/dashboard" {
  const dashboard = input.pathname.startsWith("/dashboard");
  if (!input.configured) return dashboard ? "/" : "next";
  if (!input.signedIn && dashboard) return "/";
  if (input.signedIn && input.pathname === "/") return "/dashboard";
  return "next";
}

/** Relative callback destinations. A failed exchange stays on the app origin. */
export function authCallbackTarget(input: { configured: boolean; codeAccepted: boolean; otpAccepted: boolean }) {
  if (!input.configured) return "/" as const;
  if (input.codeAccepted || input.otpAccepted) return "/dashboard" as const;
  return "/?error=auth_callback_failed" as const;
}
