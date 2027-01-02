import { createAdminClient } from "@/lib/supabase/admin";
import type { AuthorizeAiAttempt } from "@/lib/ai-provider";

// The caller must provide an ID from a verified authenticated session,
// never a client-provided account ID. Does not pass content to the counter.
export function aiAttemptBudget(userId: string): AuthorizeAiAttempt {
  return async () => {
    try {
      const { data, error } = await createAdminClient().rpc("reserve_ai_attempt", { p_user_id: userId }).abortSignal(AbortSignal.timeout(1800));
      return !error && data === true;
    } catch {
      return false;
    }
  };
}
