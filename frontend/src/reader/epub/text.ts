// A TXT opens in the EPUB reader as a simple book the app builds (T10, item 5).

/** Bytes to text, with the same rules as `decode_text` in Rust: offsets must mean the same there and here. */
export function decodeText(bytes: ArrayBuffer): string {
  const all = new Uint8Array(bytes);
  if (all[0] === 0xff && all[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (all[0] === 0xfe && all[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  const hasBom = all[0] === 0xef && all[1] === 0xbb && all[2] === 0xbf;
  try {
    return new TextDecoder("utf-8", { fatal: !hasBom }).decode(bytes);
  } catch {
    return new TextDecoder(utf16WithoutBom(all) ?? "windows-1252").decode(bytes);
  }
}

/** Latin text in UTF-16 has a zero in every other byte: odd ones in little endian, even ones in big endian. */
function utf16WithoutBom(bytes: Uint8Array): string | null {
  const pairs = bytes.length / 2;
  if (pairs < 2 || !Number.isInteger(pairs)) return null;
  const zeros = [0, 0];
  bytes.forEach((byte, at) => {
    if (byte === 0) zeros[at % 2] = (zeros[at % 2] ?? 0) + 1;
  });
  const [even = 0, odd = 0] = zeros;
  if (odd * 3 >= pairs * 2 && even === 0) return "utf-16le";
  if (even * 3 >= pairs * 2 && odd === 0) return "utf-16be";
  return null;
}

export interface Paragraph {
  /** What the page shows: every run of whitespace as one space. */
  text: string;
  /** The same piece of the file, untouched. */
  source: string;
  /** Where `source` starts in the text of the file. */
  start: number;
}

/** A line break, never the first half of a `\r\n`. */
const BREAK = "(?:\\r\\n|\\n|\\r(?!\\n))";
const BLANK_LINE = new RegExp(`${BREAK}[^\\S\\r\\n]*${BREAK}`, "g");
const LINE = new RegExp(BREAK, "g");

/** Paragraphs split by blank lines; a file without blank lines has one paragraph per line. */
export function paragraphsOf(text: string): Paragraph[] {
  const separator = text.search(BLANK_LINE) >= 0 ? BLANK_LINE : LINE;
  const paragraphs: Paragraph[] = [];
  let from = 0;
  const add = (to: number) => {
    const piece = text.slice(from, to);
    const source = piece.trim();
    if (source) paragraphs.push({ text: source.replace(/\s+/g, " "), source, start: from + piece.length - piece.trimStart().length });
  };
  for (const found of text.matchAll(separator)) {
    add(found.index);
    from = found.index + found[0].length;
  }
  add(text.length);
  return paragraphs;
}

/** Groups paragraphs into sections of about `maxChars`, so a long text is not one huge page. */
export function sectionsOf(paragraphs: Paragraph[], maxChars: number): Paragraph[][] {
  const sections: Paragraph[][] = [[]];
  let size = 0;
  for (const paragraph of paragraphs) {
    const current = sections[sections.length - 1] as Paragraph[];
    if (current.length > 0 && size + paragraph.text.length > maxChars) {
      sections.push([paragraph]);
      size = paragraph.text.length;
    } else {
      current.push(paragraph);
      size += paragraph.text.length;
    }
  }
  return sections;
}

/** One section as an HTML document; every paragraph is escaped text in a <p>. */
export function sectionHtml(paragraphs: Paragraph[], title: string, language: string | null): string {
  const lang = language ? ` lang="${escape(language)}"` : "";
  const body = paragraphs.map((paragraph) => `<p>${escape(paragraph.text)}</p>`).join("\n");
  return `<!DOCTYPE html>\n<html${lang}><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>\n${body}\n</body></html>`;
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
