import { connection } from "next/server";
import { reminderWorkerEnabled } from "@/lib/reminder-worker";

/** Disabled unless the repository variable is exactly true. Hosted profiles are not processed. */
export async function POST() {
  await connection();
  if (!reminderWorkerEnabled()) {
    return Response.json(
      { enabled: false, processed: 0, persisted: false },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { enabled: true, processed: 0, persisted: false, error: "hosted profiles are not processed in this milestone" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
