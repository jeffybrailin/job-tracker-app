import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-policy";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { rememberResume, resumeHasContent } from "@/lib/career-platform";
import { parseStudentProfile, withPreservedProfileFields } from "@/lib/opportunity";
import { parseResume } from "@/lib/records";
import { createClient } from "@/lib/supabase/server";
import { docxToText } from "@/lib/resume/docx";
import { extractResumeLocally } from "@/lib/resume/local";
import { aiAttemptBudget } from "@/lib/ai-budget";
import { parseResumeText } from "@/lib/resume/extract";
import { RESUME_REQUEST_LIMIT, resumeFileProblem } from "@/lib/resume/upload-policy";


function reply(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readForm(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;/i.test(type) || !request.body) return null;
  const reader = request.body.getReader();
  const parts: Buffer[] = [];
  let size = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > RESUME_REQUEST_LIMIT) {
      await reader.cancel().catch(() => {});
      throw new RangeError("Upload exceeds the request limit.");
    }
    parts.push(Buffer.from(next.value));
  }
  return new Response(new Uint8Array(Buffer.concat(parts, size)), { headers: { "Content-Type": type } }).formData();
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: "Upload from the Grow Track page." }, 403);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ error: "Sign in required." }, 401);
  if (Number(request.headers.get("content-length")) > RESUME_REQUEST_LIMIT) {
    return reply({ error: "Choose a resume that is 4 MB or smaller." }, 413);
  }

  let form: FormData | null;
  try {
    form = await readForm(request);
  } catch (error) {
    return error instanceof RangeError
      ? reply({ error: "Choose a resume that is 4 MB or smaller." }, 413)
      : reply({ error: "The upload could not be read. Please choose the file again." }, 400);
  }
  const file = form?.get("file");
  if (!(file instanceof File)) return reply({ error: "Choose a PDF or DOCX resume." }, 400);
  const problem = resumeFileProblem(file);
  if (problem) return reply({ error: problem }, 400);
  const buffer = Buffer.from(await file.arrayBuffer());
  const docx = /\.docx$/i.test(file.name);
  let raw = "";
  if (docx) {
    if (buffer.subarray(0, 2).toString("ascii") !== "PK") {
      return reply({ error: "That file is not a readable DOCX." }, 422);
    }
    try {
      raw = docxToText(buffer);
    } catch (error) {
      return reply({ error: error instanceof Error ? error.message : "That DOCX could not be read." }, 422);
    }
  } else {
    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return reply({ error: "That file is not a readable PDF." }, 422);
    }
    let parsedPdf: Awaited<ReturnType<typeof pdfParse>>;
    try {
      parsedPdf = await pdfParse({ data: new Uint8Array(buffer), isEvalSupported: false }, { max: 25 });
    } catch {
      return reply({ error: "That PDF could not be read. Export a new, unlocked PDF and try again." }, 422);
    }
    if (parsedPdf.numpages > 25) return reply({ error: "Choose a PDF with 25 pages or fewer." }, 422);
    raw = parsedPdf.text ?? "";
  }

  let resume;
  let provider = "local";
  let method: "local" | "ai" = "local";
  if (form?.get("ai_consent") === "yes" && (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY)) {
    try {
      const extracted = await parseResumeText(raw, true, form.get("ai_provider") ?? undefined, aiAttemptBudget(user.id));
      resume = extracted.resume;
      provider = extracted.provider;
      method = "ai";
    } catch {
      // Local import remains available when a configured provider is down.
    }
  }
  if (!resume) {
    try {
      resume = extractResumeLocally(raw);
    } catch (error) {
      return reply({ error: error instanceof Error ? error.message : "The PDF could not be imported." }, 422);
    }
  }

  const { data: existing, error: readError } = await supabase
    .from("profiles")
    .select("parsed_resume_json, student_profile_json")
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) return reply({ error: "The resume could not be saved. Please try again." }, 503);
  const student = parseStudentProfile(existing?.student_profile_json);
  const previous = parseResume(existing?.parsed_resume_json);
  const savedAt = new Date().toISOString();
  let versions = student.resumeVersions;
  if (resumeHasContent(previous)) {
    versions = rememberResume(versions, { id: randomUUID(), label: "Earlier import", savedAt, resume: previous });
  }
  const label = file.name.replace(/[^\w. -]+/g, "").slice(0, 80) || (docx ? "DOCX import" : "PDF import");
  versions = rememberResume(versions, { id: randomUUID(), label, savedAt, resume });
  const { error } = await supabase.from("profiles").upsert({
    user_id: user.id,
    parsed_resume_json: resume,
    student_profile_json: withPreservedProfileFields(existing?.student_profile_json, { ...student, resumeVersions: versions }),
  }, { onConflict: "user_id" });
  if (error) return reply({ error: "The resume could not be saved. Please try again." }, 503);

  return reply({ resume, method, provider });
}
