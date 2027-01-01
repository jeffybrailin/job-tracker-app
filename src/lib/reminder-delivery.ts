import { reminderDeliveryMode, reminderMailPayload } from "./reminders.ts";

type DeliveryEnv = { RESEND_API_KEY?: string; REMINDER_FROM_EMAIL?: string };

/** Does not send mail unless Resend is already configured. A failed send leaves the in-app reminder in place. */
export async function deliverReminder(input: {
  to: string;
  title: string;
  dueAt: string;
  timezone: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  env?: DeliveryEnv;
  fetchImpl?: typeof fetch;
}): Promise<"in_app" | "sent" | "failed"> {
  const env = input.env ?? {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    REMINDER_FROM_EMAIL: process.env.REMINDER_FROM_EMAIL,
  };
  if (reminderDeliveryMode(env) !== "resend") return "in_app";
  const send = input.fetchImpl ?? fetch;
  try {
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      signal: input.signal,
      body: JSON.stringify(reminderMailPayload({
        to: input.to,
        from: (env.REMINDER_FROM_EMAIL ?? "").trim(),
        title: input.title,
        dueAt: input.dueAt,
        timezone: input.timezone,
      })),
    });
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
