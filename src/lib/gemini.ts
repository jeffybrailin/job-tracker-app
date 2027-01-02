import { generate } from "./ai-provider.ts";

// Pasted email consent covers Gemini only.
export async function geminiJson(instruction: string, source: string) {
  return (await generate(["gemini"], instruction, source, parsed => parsed))?.value ?? null;
}
