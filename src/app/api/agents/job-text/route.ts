import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-policy";
import { textFromDocument } from "@/lib/resume/document-text";
import { RESUME_REQUEST_LIMIT, resumeFileProblem } from "@/lib/resume/upload-policy";
import { createClient } from "@/lib/supabase/server";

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
    return reply({ error: "Choose a job description that is 4 MB or smaller." }, 413);
  }

  let form: FormData | null;
  try {
    form = await readForm(request);
  } catch (error) {
    return error instanceof RangeError
      ? reply({ error: "Choose a job description that is 4 MB or smaller." }, 413)
      : reply({ error: "The upload could not be read. Paste the description instead." }, 400);
  }
  const file = form?.get("file");
  if (!(file instanceof File)) return reply({ error: "Choose a PDF or DOCX job description." }, 400);
  const problem = resumeFileProblem(file, "job description");
  if (problem) return reply({ error: problem }, 400);
  const extracted = await textFromDocument(file.name, Buffer.from(await file.arrayBuffer()));
  if ("error" in extracted) return reply({ error: extracted.error }, 422);
  return reply({ text: extracted.text });
}
