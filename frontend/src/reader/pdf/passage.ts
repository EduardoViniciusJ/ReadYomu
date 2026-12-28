// Finds a passage of a PDF that may not be on screen: the text of its pages is drawn out of
// sight, and the place is measured there as in a selection of the user.
import type { HighlightPlace, PassagePart, PassageRequest } from "../../contracts";
import { alikeAfter, alikeBefore, type Span } from "../annotations/quote";
import { rangeAt } from "../textMatch";
import type { PdfDocument } from "./engine";
import { placeOf } from "./highlights";

/** The place of a passage; null when a page has no such text. */
export async function locateInPdf(doc: PdfDocument, { parts, prefix, suffix }: PassageRequest): Promise<HighlightPlace | null> {
  if (parts.length === 0) return null;
  const holder = outOfSight();
  try {
    const layers: HTMLElement[] = [];
    const spans: Span[] = [];
    for (const [at, part] of parts.entries()) {
      const layer = await drawText(doc, part.segment, holder);
      // Only the ends of the passage have known neighbors.
      const span = findLetters(layer.textContent ?? "", part, at === 0 ? prefix : "", at === parts.length - 1 ? suffix : "");
      if (!span) return null;
      layers.push(layer);
      spans.push(span);
    }
    return placeOf(layers, through(layers, spans));
  } finally {
    holder.remove();
  }
}

/** In the page, so that it has a layout, but never seen, focused or read aloud. */
function outOfSight(): HTMLElement {
  const holder = document.createElement("div");
  holder.inert = true;
  holder.setAttribute("aria-hidden", "true");
  // Set through the CSSOM, which the CSP allows.
  Object.assign(holder.style, { position: "fixed", top: "0", left: "0", visibility: "hidden", pointerEvents: "none" });
  document.body.append(holder);
  return holder;
}

/** The text layer of a page at zoom 1, inside `holder`. */
async function drawText(doc: PdfDocument, index: number, holder: HTMLElement): Promise<HTMLElement> {
  const handle = await doc.page(index);
  try {
    const page = document.createElement("div");
    page.setAttribute("data-page", String(index));
    Object.assign(page.style, { position: "absolute", width: `${handle.size.width}px`, height: `${handle.size.height}px` });
    const layer = document.createElement("div");
    layer.className = "pdf-text-layer";
    // pdf.css shows only the layers marked like this.
    layer.setAttribute("data-text-layer", "");
    page.append(layer);
    holder.append(page);
    await handle.draw(1, null, layer).done;
    return layer;
  } finally {
    handle.release();
  }
}

/** From the start in the first layer to the end in the last one. */
function through(layers: HTMLElement[], spans: Span[]): Range {
  const [first, last] = [layers[0] as HTMLElement, layers.at(-1) as HTMLElement];
  const [from, to] = [spans[0] as Span, spans.at(-1) as Span];
  const range = rangeAt(first, from.start, from.end);
  const end = rangeAt(last, to.start, to.end);
  range.setEnd(end.endContainer, end.endOffset);
  return range;
}

/**
 * Where the text Rust read is in the text pdf.js read. Two libraries: hyphens, ligatures and
 * spaces differ, so only letters and digits count. Of equal texts, the one with the most alike
 * neighbors and then the nearest one.
 */
export function findLetters(text: string, { text: quote, start: near }: Pick<PassagePart, "text" | "start">, prefix: string, suffix: string): Span | null {
  const wanted = lettersOf(quote).letters;
  if (!wanted) return null;
  const { letters, places } = lettersOf(text);
  const [before, after] = [lettersOf(prefix).letters, lettersOf(suffix).letters];
  let best: (Span & { alike: number; far: number }) | null = null;
  for (let at = letters.indexOf(wanted); at >= 0; at = letters.indexOf(wanted, at + 1)) {
    const past = at + wanted.length;
    const start = places[at]?.start ?? 0;
    const alike = alikeBefore(letters, at, before) + alikeAfter(letters, past, after);
    const far = Math.abs(start - near);
    if (!best || alike > best.alike || (alike === best.alike && far < best.far)) best = { start, end: places[past - 1]?.end ?? start, alike, far };
  }
  return best && withPunctuation(text, best, quote);
}

const OUTER = /^[^\p{Alphabetic}\p{N}]*|[^\p{Alphabetic}\p{N}\p{M}]*$/gu;

/** The quotes, the period and other signs around the letters, when the page has them there too. */
function withPunctuation(text: string, { start, end }: Span, quote: string): Span {
  const [before = "", after = ""] = quote.match(OUTER) ?? [];
  const isSpace = (character: string) => /\s/.test(character);
  let first = start;
  let at = start;
  for (const sign of Array.from(before).reverse().filter((sign) => !isSpace(sign))) {
    while (at > 0 && isSpace(text[at - 1] as string)) at--;
    if (!text.slice(0, at).endsWith(sign)) break;
    first = at -= sign.length;
  }
  // An accent of its own after the last letter.
  let last = end + (/^\p{M}*/u.exec(text.slice(end))?.[0].length ?? 0);
  at = last;
  for (const sign of Array.from(after).filter((sign) => !isSpace(sign))) {
    while (at < text.length && isSpace(text[at] as string)) at++;
    if (!text.startsWith(sign, at)) break;
    last = at += sign.length;
  }
  return { start: first, end: last };
}

/** The letters and digits, as `same_letters` in Rust compares them, and where each one was. */
function lettersOf(text: string): { letters: string; places: Span[] } {
  const places: Span[] = [];
  let letters = "";
  let start = 0;
  for (const character of text) {
    const end = start + character.length;
    const plain = character.normalize("NFKD").replace(/[^\p{Alphabetic}\p{N}]/gu, "").toLowerCase();
    letters += plain;
    for (let unit = 0; unit < plain.length; unit++) places.push({ start, end });
    start = end;
  }
  return { letters, places };
}
