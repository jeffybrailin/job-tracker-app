export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_REQUEST_LIMIT = RESUME_MAX_BYTES + 32 * 1024;

const PDF_TYPES = new Set(["application/pdf", "application/octet-stream"]);
const DOCX_TYPES = new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"]);

export function resumeFileProblem(file: { name: string; type: string; size: number }, noun = "resume") {
  const pdf = /\.pdf$/i.test(file.name);
  const docx = /\.docx$/i.test(file.name);
  if (!file.size) return `Choose a nonempty ${noun}.`;
  if (file.size > RESUME_MAX_BYTES) return `Choose a ${noun} that is 4 MB or smaller.`;
  if (!pdf && !docx) return `Choose a PDF or DOCX ${noun}.`;
  if (file.type && !(pdf ? PDF_TYPES : DOCX_TYPES).has(file.type)) return `Choose a PDF or DOCX ${noun}.`;
  return null;
}
