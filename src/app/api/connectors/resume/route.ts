import { NextResponse } from "next/server";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { createClient } from "@/lib/supabase/server";
import { parseResumeText } from "@/lib/resume/extract";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Upload a PDF resume." }, { status: 400 });
  }
  if (file.type && file.type !== "application/pdf") {
    return NextResponse.json({ error: "Only PDF files can be parsed." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Keep the PDF under 5 MB." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const parsedPdf = await pdfParse(buffer);
  let extracted: Awaited<ReturnType<typeof parseResumeText>>;
  try {
    extracted = await parseResumeText(parsedPdf.text ?? "");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Resume parsing failed.";
    return NextResponse.json({ error: message }, { status: 422 });
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("full_name, headline")
    .eq("user_id", user.id)
    .maybeSingle();

  const fullName = existing?.full_name?.trim()
    ? existing.full_name
    : extracted.fullName;
  const headline = existing?.headline?.trim()
    ? existing.headline
    : extracted.headline ||
      (extracted.resume.experience[0]
        ? `${extracted.resume.experience[0].role} at ${extracted.resume.experience[0].company}`.trim()
        : "");

  const { error } = await supabase
    .from("profiles")
    .update({
      parsed_resume_json: extracted.resume,
      full_name: fullName,
      headline,
    })
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    resume: extracted.resume,
    full_name: fullName,
    headline,
  });
}
