declare module "pdf-parse/lib/pdf-parse.js" {
  interface PdfParseResult {
    text: string;
    numpages: number;
  }

  function pdfParse(source: { data: Uint8Array; isEvalSupported: false }, options?: { max?: number }): Promise<PdfParseResult>;

  export default pdfParse;
}
