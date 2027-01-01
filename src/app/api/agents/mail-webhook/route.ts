import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { runMailPipeline } from "@/lib/mail/pipeline";
import { userIdFromWebhookToken } from "@/lib/mail/token";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const header = request.headers.get("x-grow-track-token") ?? "";
  const url = new URL(request.url);
  const token = header || url.searchParams.get("token") || "";
  let userId: string | null = null;
  try {
    userId = userIdFromWebhookToken(token);
  } catch {
    return NextResponse.json({ error: "Webhook signing is not configured." }, { status: 503 });
  }
  if (!userId) {
    return NextResponse.json({ error: "Unknown webhook token." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    sender?: string;
    from?: string;
    subject?: string;
    text?: string;
    snippet?: string;
  } | null;
  const text = body?.text || body?.snippet || "";
  if (!text.trim()) {
    return NextResponse.json({ error: "Email text is required." }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const result = await runMailPipeline(supabase, userId, {
      sender: body?.sender || body?.from,
      subject: body?.subject,
      text,
    }, { applyStatus: true });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/mail-agents");
    return NextResponse.json({ ok: true, stage: result.event.classified_stage });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failed.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
