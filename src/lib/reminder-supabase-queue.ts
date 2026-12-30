import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/admin.ts";
import { createSqlReminderQueue, type ReminderSqlExecutor } from "./reminder-queue-sql.ts";
import type { ReminderQueue } from "./reminder-batch.ts";

function supabaseExecutor(client: SupabaseClient): ReminderSqlExecutor {
  return {
    async enqueue(args) {
      const { data, error } = await client.rpc("enqueue_reminder_delivery", args);
      if (error) throw error;
      return data;
    },
    async cancel(args) {
      const { data, error } = await client.rpc("cancel_reminder_delivery", args);
      if (error) throw error;
      return data;
    },
    async unsubscribe(args) {
      const { data, error } = await client.rpc("unsubscribe_reminder_deliveries", args);
      if (error) throw error;
      return data;
    },
    async claim(args) {
      const { data, error } = await client.rpc("claim_reminder_deliveries", args);
      if (error) throw error;
      return data;
    },
    async settle(args) {
      const { data, error } = await client.rpc("settle_reminder_delivery", args);
      if (error) throw error;
      return data;
    },
    async accountEmail(userId) {
      const { data, error } = await client.rpc("reminder_account_email", { p_user_id: userId });
      if (error) throw error;
      return typeof data === "string" ? data : null;
    },
  };
}

/** Opens the service-role queue. A missing key or URL returns null and must not send. */
export async function openSupabaseReminderQueue(): Promise<ReminderQueue | null> {
  try {
    return createSqlReminderQueue(supabaseExecutor(createAdminClient()), "supabase");
  } catch {
    return null;
  }
}
