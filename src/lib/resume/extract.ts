import { generate, providerOrder, type AuthorizeAiAttempt } from "../ai-provider.ts";
import type { ParsedResume } from "@/lib/types/database";
import { parseResume } from "../records.ts";
import { extractResumeLocally } from "./local.ts";

const PROMPT = `Extract a resume into JSON with this exact shape and no extra keys:
{
  "full_name": "",
  "headline": "",
  "summary": "",
  "skills": [],
  "experience": [{ "role": "", "company": "", "duration": "", "highlights": [] }],
  "education": [{ "degree": "", "institution": "", "year": "" }],
  "projects": [{ "name": "", "tech_stack": [], "description": "" }],
  "certifications": [],
  "achievements": [],
  "contact": { "email": "", "phone": "", "location": "" }
}
Use empty strings and empty arrays when a field is missing. Extract contact, certifications and achievements verbatim; never invent details. headline should be a single line such as the current role and company.`;

export async function parseResumeText(text: string, consent: boolean, choice: unknown, authorizeAttempt: AuthorizeAiAttempt): Promise<{
  provider: string;
  resume: ParsedResume;
  fullName: string;
  headline: string;
}> {
  const clipped = text.replace(/\s+/g, " ").trim().slice(0, 14000);
  if (clipped.length < 40) {
    throw new Error("The PDF did not contain enough readable text.");
  }

  // The deterministic Resume Studio parser keeps the extra sections even when
  // an opted-in provider returns the older resume shape.
  let local: ParsedResume | undefined;
  try { local = extractResumeLocally(text); } catch { /* Unlabelled resumes can still be parsed by AI. */ }
  const normalized = clipped.normalize("NFKC").toLowerCase();
  const grounded = (value: string | undefined) => {
    const candidate = value?.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    return candidate && normalized.includes(candidate) ? value! : "";
  };

  const result = await generate(providerOrder(consent, choice, "configured"), PROMPT, clipped, parsed => {
    if (![parsed.skills, parsed.experience, parsed.projects, parsed.education].every(Array.isArray)) return null;
    const resume = parseResume(parsed);
    resume.certifications = local?.certifications?.length
      ? local.certifications : (resume.certifications ?? []).filter(value => !!grounded(value));
    resume.achievements = local?.achievements?.length
      ? local.achievements : (resume.achievements ?? []).filter(value => !!grounded(value));
    resume.contact = {
      email: local?.contact?.email || grounded(resume.contact?.email),
      phone: local?.contact?.phone || grounded(resume.contact?.phone),
      location: local?.contact?.location || grounded(resume.contact?.location),
    };
    if (!resume.summary && !resume.skills.length && !resume.experience.length &&
        !resume.projects.length && !resume.education.length && !resume.certifications.length && !resume.achievements.length) return null;
    return {
      resume,
      fullName: typeof parsed.full_name === "string" ? parsed.full_name.trim() : "",
      headline: typeof parsed.headline === "string" ? parsed.headline.trim() : "",
    };
  }, authorizeAttempt);
  if (!result) throw new Error("AI extraction unavailable.");
  return { ...result.value, provider: result.provider };
}
