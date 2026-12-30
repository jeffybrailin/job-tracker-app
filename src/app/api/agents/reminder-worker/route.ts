import { connection } from "next/server";
import { handleReminderWorker } from "@/lib/reminder-batch";

/** Disabled unless GROW_TRACK_REMINDER_WORKER_ENABLED is exactly true. No hosted queue is opened here. */
export async function POST(request: Request) {
  await connection();
  return handleReminderWorker(request);
}
