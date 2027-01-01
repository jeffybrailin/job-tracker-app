import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isSameOrigin } from "@/lib/request-policy";
import { DELETE_CONFIRMATION, freshAuthentication } from "@/lib/account-deletion";

function reply(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  // No third-party origin, GET, query-param user ID, or non-browser form submission.
  if (!request.headers.get("origin") || !isSameOrigin(request) || request.headers.get("sec-fetch-site") === "cross-site")
    return reply({ error: "Make this request from your Grow Track settings." }, 403);
  if (process.env.GROW_TRACK_ACCOUNT_DELETION_ENABLED !== "true" || !process.env.SUPABASE_SERVICE_ROLE_KEY || !supabaseConfigured())
    return reply({ error: "Self-service deletion is not enabled on this deployment." }, 503);
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 256 || !request.body)
    return reply({ error: "Invalid confirmation." }, 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > 256) { await reader.cancel().catch(() => {}); return reply({ error: "Invalid confirmation." }, 400); }
    chunks.push(part.value);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return reply({ error: "Invalid confirmation." }, 400); }
  if (!body || typeof body !== "object" || Object.keys(body).length !== 1 ||
      (body as {confirmation?: unknown}).confirmation !== DELETE_CONFIRMATION)
    return reply({ error: "Type the exact account deletion confirmation." }, 400);
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return reply({ error: "Sign in required." }, 401);
  const { data: verified, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError || !freshAuthentication(verified?.claims, user.id, Date.now()))
    return reply({ error: "Sign out, sign in again, and return here within five minutes before deleting." }, 403);
  const result = await createAdminClient().auth.admin.deleteUser(user.id, false);
  if (result.error) return reply({ error: "Deletion could not be confirmed. Please do not assume your account was removed." }, 503);
  // The hard delete cascades to user-owned tables; session refresh becomes invalid.
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  return reply({ deleted: true }, 200);
}
