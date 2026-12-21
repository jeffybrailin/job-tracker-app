import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-policy";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { createClient } from "@/lib/supabase/server";
import { extractResumeLocally } from "@/lib/resume/local";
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
    return reply({ error: "Choose a PDF that is 4 MB or smaller." }, 413);
  }

  let form: FormData | null;
  try {
    form = await readForm(request);
  } catch (error) {
    return error instanceof RangeError
      ? reply({ error: "Choose a PDF that is 4 MB or smaller." }, 413)
      : reply({ error: "The upload could not be read. Please choose the PDF again." }, 400);
  }
  const file = form?.get("file");
  if (!(file instanceof File)) return reply({ error: "Choose a PDF resume." }, 400);
  const problem = resumeFileProblem(file);
  if (problem) return reply({ error: problem }, 400);
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return reply({ error: "That file is not a readable PDF." }, 422);
  }
  let parsedPdf: Awaited<ReturnType<typeof pdfParse>>;
  try {
    // Give PDF.js its own typed array and disable runtime font evaluation.
    parsedPdf = await pdfParse({ data: new Uint8Array(buffer), isEvalSupported: false }, { max: 25 });
  } catch {
    return reply({ error: "That PDF could not be read. Export a new, unlocked PDF and try again." }, 422);
  }
  if (parsedPdf.numpages > 25) return reply({ error: "Choose a PDF with 25 pages or fewer." }, 422);

  let resume;
  let method: "local" | "ai" = "local";
  const raw = parsedPdf.text ?? "";
  if (form?.get("ai_consent") === "yes" && (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY)) {
    try {
      resume = (await parseResumeText(raw)).resume;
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

  const { error } = await supabase.from("profiles").upsert({
    user_id: user.id,
    parsed_resume_json: resume,
  }, { onConflict: "user_id" });
  if (error) return reply({ error: "The resume could not be saved. Please try again." }, 503);

  return reply({ resume, method });
}
