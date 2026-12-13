// A TXT opens in the EPUB reader as a simple book the app builds (T10, item 5).

/** Bytes to text: UTF-8 or UTF-16 with a BOM, UTF-8, or Windows-1252 when it is not valid UTF-8. */
export function decodeText(_bytes: ArrayBuffer): string {
  return "";
}

/** Paragraphs split by blank lines; a file without blank lines has one paragraph per line. */
export function paragraphsOf(_text: string): string[] {
  return [];
}

/** Groups paragraphs into sections of about `maxChars`, so a long text is not one huge page. */
export function sectionsOf(_paragraphs: string[], _maxChars: number): string[][] {
  return [];
}

/** One section as an HTML document; every paragraph is escaped text in a <p>. */
export function sectionHtml(_paragraphs: string[], _title: string, _language: string | null): string {
  return "";
}
