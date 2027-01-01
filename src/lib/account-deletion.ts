export const DELETE_CONFIRMATION = "DELETE MY ACCOUNT";
export function freshAuthentication(claims: unknown, owner: string, nowMs: number): boolean {
  if (!claims || typeof claims !== "object") return false;
  const c = claims as {sub?: unknown; role?: unknown; amr?: unknown};
  if (c.sub !== owner || c.role !== "authenticated" || !Array.isArray(c.amr)) return false;
  const seconds = nowMs / 1000;
  // A refreshed access token is not a fresh login. Accept only documented login methods.
  return c.amr.some(factor => factor && typeof factor === "object"
    && ["oauth", "otp", "magiclink", "password"].includes(factor.method)
    && typeof factor.timestamp === "number" && Number.isFinite(factor.timestamp)
    && factor.timestamp <= seconds + 15 && factor.timestamp >= seconds - 300);
}
