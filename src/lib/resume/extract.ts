import type { ParsedResume } from "@/lib/types/database";
import { parseResume } from "@/lib/records";

const PROMPT = `Extract a resume into JSON with this exact shape and no extra keys:
{
  "full_name": "",
  "headline": "",
  "summary": "",
  "skills": [],
  "experience": [{ "role": "", "company": "", "duration": "", "highlights": [] }],
  "education": [{ "degree": "", "institution": "", "year": "" }],
  "projects": [{ "name": "", "tech_stack": [], "description": "" }]
}
Use empty strings and empty arrays when a field is missing. headline should be a single line such as the current role and company.`;

export async function parseResumeText(text: string): Promise<{
  resume: ParsedResume;
  fullName: string;
  headline: string;
}> {
  const clipped = text.replace(/\s+/g, " ").trim().slice(0, 14000);
  if (clipped.length < 40) {
    throw new Error("The PDF did not contain enough readable text.");
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const raw = geminiKey
    ? await askGemini(geminiKey, clipped)
    : groqKey
      ? await askGroq(groqKey, clipped)
      : null;

  if (!raw) {
    throw new Error("Set GEMINI_API_KEY or GROQ_API_KEY to parse a resume.");
  }

  const parsed = JSON.parse(extractJson(raw)) as Record<string, unknown>;
  return {
    resume: parseResume(parsed),
    fullName: typeof parsed.full_name === "string" ? parsed.full_name.trim() : "",
    headline: typeof parsed.headline === "string" ? parsed.headline.trim() : "",
  };
}

async function askGemini(key: string, resumeText: string) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${PROMPT}\n\nResume:\n${resumeText}` }],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      }),
    },
  );
  if (!response.ok) {
    throw new Error("Gemini could not read that resume.");
  }
  const body = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
}

async function askGroq(key: string, resumeText: string) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: resumeText },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error("Groq could not read that resume.");
  }
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return body.choices?.[0]?.message?.content ?? "";
}

function extractJson(value: string) {
  const trimmed = value.trim();
  if (trimmed.startsWith("{")) {
    return trimmed;
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  throw new Error("The model did not return resume JSON.");
}
