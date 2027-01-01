import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-policy";
import { runMailPipeline } from "@/lib/mail/pipeline";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Import from the Grow Track page." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 70000) return NextResponse.json({ error: "The email is too long." }, { status: 413 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    sender?: string;
    subject?: string;
    text?: string;
    apply_status?: boolean;
    ai_consent?: boolean;
  } | null;
  if (typeof body?.text !== "string" || !body.text.trim()) {
    return NextResponse.json({ error: "Paste the email text first." }, { status: 400 });
  }

  try {
    const result = await runMailPipeline(supabase, user.id, {
      sender: typeof body.sender === "string" ? body.sender.slice(0, 240) : undefined,
      subject: typeof body.subject === "string" ? body.subject.slice(0, 180) : undefined,
      text: body.text.slice(0, 12000),
    }, { applyStatus: body.apply_status === true, useAi: body.ai_consent === true });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/mail-agents");
    revalidatePath("/dashboard/tracker");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The mail agents could not finish.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
