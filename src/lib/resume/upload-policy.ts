export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_REQUEST_LIMIT = RESUME_MAX_BYTES + 32 * 1024;

export function resumeFileProblem(file: { name: string; type: string; size: number }) {
  if (!file.size) return "Choose a nonempty PDF.";
  if (file.size > RESUME_MAX_BYTES) return "Choose a PDF that is 4 MB or smaller.";
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf" && file.type !== "application/octet-stream")) {
    return "Choose a PDF resume.";
  }
  return null;
}
