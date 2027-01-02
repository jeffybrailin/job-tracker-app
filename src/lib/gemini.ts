import { generate, type AuthorizeAiAttempt } from "./ai-provider.ts";

// Pasted email consent covers Gemini only.
export async function geminiJson(instruction: string, source: string, authorizeAttempt: AuthorizeAiAttempt) {
  return (await generate(["gemini"], instruction, source, parsed => parsed, authorizeAttempt))?.value ?? null;
}
