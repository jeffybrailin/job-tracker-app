import { connection } from "next/server";
import { handleReminderWorker } from "@/lib/reminder-batch";
import { openSupabaseReminderQueue } from "@/lib/reminder-supabase-queue";
import { reminderWorkerEnabled } from "@/lib/reminder-worker";

/** Disabled unless GROW_TRACK_REMINDER_WORKER_ENABLED is exactly true. A disabled call does not open the queue. */
export async function POST(request: Request) {
  await connection();
  if (!reminderWorkerEnabled()) return handleReminderWorker(request);
  const store = await openSupabaseReminderQueue();
  return handleReminderWorker(request, { store });
}
