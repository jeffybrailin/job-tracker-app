import { generate, providerOrder } from "../ai-provider.ts";
import type { ParsedResume } from "@/lib/types/database";
import { parseResume } from "../records.ts";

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

export async function parseResumeText(text: string, consent: boolean, choice: unknown): Promise<{
  provider: string;
  resume: ParsedResume;
  fullName: string;
  headline: string;
}> {
  const clipped = text.replace(/\s+/g, " ").trim().slice(0, 14000);
  if (clipped.length < 40) {
    throw new Error("The PDF did not contain enough readable text.");
  }

  const result = await generate(providerOrder(consent, choice, "configured"), PROMPT, clipped, parsed => {
    if (![parsed.skills, parsed.experience, parsed.projects, parsed.education].every(Array.isArray)) return null;
    const resume = parseResume(parsed);
    if (!resume.summary && !resume.skills.length && !resume.experience.length &&
        !resume.projects.length && !resume.education.length) return null;
    return {
      resume,
      fullName: typeof parsed.full_name === "string" ? parsed.full_name.trim() : "",
      headline: typeof parsed.headline === "string" ? parsed.headline.trim() : "",
    };
  });
  if (!result) throw new Error("AI extraction unavailable.");
  return { ...result.value, provider: result.provider };
}
