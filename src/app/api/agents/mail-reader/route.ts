import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { runMailPipeline } from "@/lib/mail/pipeline";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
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
  } | null;
  if (!body?.text?.trim()) {
    return NextResponse.json({ error: "Paste the email text first." }, { status: 400 });
  }

  try {
    const result = await runMailPipeline(supabase, user.id, {
      sender: body.sender,
      subject: body.subject,
      text: body.text,
    });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/mail-agents");
    revalidatePath("/dashboard/tracker");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The mail agents could not finish.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
