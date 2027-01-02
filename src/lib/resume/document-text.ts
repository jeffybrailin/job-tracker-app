import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { docxToText } from "./docx.ts";
import { sanitizeDocumentText } from "./plain-text.ts";

export async function textFromDocument(name: string, buffer: Buffer) {
  if (/\.docx$/i.test(name)) {
    if (buffer.subarray(0, 2).toString("ascii") !== "PK") return { error: "That file is not a readable DOCX." };
    try {
      const text = sanitizeDocumentText(docxToText(buffer));
      if (text.length < 40) return { error: "That file has too little text. Paste the description instead." };
      return { text };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "That DOCX could not be read." };
    }
  }
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") return { error: "That file is not a readable PDF." };
  try {
    const parsed = await pdfParse({ data: new Uint8Array(buffer), isEvalSupported: false }, { max: 25 });
    if (parsed.numpages > 25) return { error: "Choose a PDF with 25 pages or fewer." };
    const text = sanitizeDocumentText(parsed.text ?? "");
    if (text.length < 40) return { error: "That file has too little text. Paste the description instead." };
    return { text };
  } catch {
    return { error: "That PDF could not be read. Paste the description instead." };
  }
}
