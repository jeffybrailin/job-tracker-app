import { inflateRawSync } from "node:zlib";

export function docxToText(buffer: Buffer) {
  const xml = zipEntry(buffer, "word/document.xml");
  if (!xml) throw new Error("That DOCX does not contain readable document text.");
  const text = xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.replace(/\s+/g, "").length < 25) throw new Error("That DOCX has very little readable text.");
  return text;
}

function zipEntry(buffer: Buffer, name: string) {
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) return null;
    const method = buffer.readUInt16LE(offset + 8);
    const compressed = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressed;
    if (dataEnd > buffer.length) return null;
    const entryName = buffer.subarray(nameStart, nameStart + nameLength).toString("utf8");
    if (entryName === name) {
      const slice = buffer.subarray(dataStart, dataEnd);
      if (method === 0) return slice.toString("utf8");
      if (method === 8) return inflateRawSync(slice).toString("utf8");
      return null;
    }
    if (compressed === 0) return null;
    offset = dataEnd;
  }
  return null;
}
