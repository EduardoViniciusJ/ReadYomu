// A TXT opens in the EPUB reader as a simple book the app builds (T10, item 5).

/** Bytes to text: UTF-8 or UTF-16 with a BOM, UTF-8, or Windows-1252 when it is not valid UTF-8. */
export function decodeText(bytes: ArrayBuffer): string {
  const start = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (start[0] === 0xff && start[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (start[0] === 0xfe && start[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Paragraphs split by blank lines; a file without blank lines has one paragraph per line. */
export function paragraphsOf(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n");
  const blocks = /\n[^\S\n]*\n/.test(lines) ? lines.split(/\n[^\S\n]*\n/) : lines.split("\n");
  return blocks.map((block) => block.replace(/\s+/g, " ").trim()).filter((block) => block.length > 0);
}

/** Groups paragraphs into sections of about `maxChars`, so a long text is not one huge page. */
export function sectionsOf(paragraphs: string[], maxChars: number): string[][] {
  const sections: string[][] = [[]];
  let size = 0;
  for (const paragraph of paragraphs) {
    const current = sections[sections.length - 1] as string[];
    if (current.length > 0 && size + paragraph.length > maxChars) {
      sections.push([paragraph]);
      size = paragraph.length;
    } else {
      current.push(paragraph);
      size += paragraph.length;
    }
  }
  return sections;
}

/** One section as an HTML document; every paragraph is escaped text in a <p>. */
export function sectionHtml(paragraphs: string[], title: string, language: string | null): string {
  const lang = language ? ` lang="${escape(language)}"` : "";
  const body = paragraphs.map((paragraph) => `<p>${escape(paragraph)}</p>`).join("\n");
  return `<!DOCTYPE html>\n<html${lang}><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>\n${body}\n</body></html>`;
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
