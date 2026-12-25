// Notes of an EPUB, to read without leaving the page. Only plain text comes out of here,
// with what is italic or bold: no markup of the book ever reaches the app's own page.
import type { FoliateBook } from "../../vendor/foliate-js/view.js";

/** A stretch of text of a note with the same look. */
export interface NoteText {
  text: string;
  italic: boolean;
  bold: boolean;
}

export interface Footnote {
  /** As in the text of the book: "1", "*". */
  mark: string;
  paragraphs: NoteText[][];
}

/** Longer than this is a chapter, not a note: the link goes there. */
const MOST_CHARS = 3000;
const EPUB_TYPES = "http://www.idpf.org/2007/ops";
const BLOCKS = "p, li, dd, aside, td, blockquote, div, section, body";
const PARAGRAPHS = new Set(["p", "li", "dd", "dt", "div", "blockquote", "br", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "aside"]);
const SILENT = new Set(["script", "style", "template", "head", "title"]);
/** A number, a letter between brackets or the usual signs. */
const MARK = /^(?:[[(]?\d{1,4}[\])]?|[*†‡§¶]{1,4}|[[(][a-z][\])])$/i;

/** The words the publisher marked the element with. */
function kinds(element: Element): string[] {
  const type = element.getAttributeNS(EPUB_TYPES, "type") ?? element.getAttribute("epub:type") ?? "";
  return `${type} ${element.getAttribute("role") ?? ""}`.split(/\s+/);
}

const isMarkedReference = (link: Element) => kinds(link).some((kind) => kind === "noteref" || kind === "doc-noteref");
const isBackLink = (link: Element) => kinds(link).some((kind) => /backlink|referrer/.test(kind)) || /^[↩↑⤴←^]\ufe0e?$/.test(link.textContent?.trim() ?? "");

/** Whether there is text of the same block before the element. */
function followsText(element: Element): boolean {
  const block = element.parentElement?.closest(BLOCKS);
  if (!block) return false;
  const before = element.ownerDocument.createRange();
  before.setStart(block, 0);
  before.setEndBefore(element);
  return before.toString().trim() !== "";
}

/**
 * The note a link points to, or null when the link is something else. Without marks from
 * the publisher, only a short sign in the middle of a text counts: in the list of notes, the
 * same sign opens the paragraph and leads back.
 */
export async function footnoteOf(link: Element, href: string, book: FoliateBook): Promise<Footnote | null> {
  const mark = link.textContent?.trim() ?? "";
  const marked = isMarkedReference(link);
  if (!href.includes("#") || (!marked && (!MARK.test(mark) || !followsText(link)))) return null;
  const target = book.resolveHref?.(href);
  const section = target && book.sections[target.index];
  if (!section) return null;
  const doc = await section.createDocument();
  const found = target.anchor(doc);
  if (!found || typeof found === "number") return null;
  const element = "startContainer" in found ? found.startContainer.parentElement : found;
  const note = element?.closest(BLOCKS);
  if (!note || note === doc.body || (note.textContent ?? "").length > MOST_CHARS) return null;
  // The sign opens the note; in the middle of a paragraph it is another reference.
  if (!marked && element && element !== note && followsText(element)) return null;
  const paragraphs = paragraphsOf(note);
  return paragraphs.length > 0 ? { mark, paragraphs } : null;
}

function paragraphsOf(note: Element): NoteText[][] {
  const paragraphs: NoteText[][] = [[]];
  const add = (text: string, italic: boolean, bold: boolean) => paragraphs.at(-1)?.push({ text, italic, bold });
  const walk = (node: Node, italic: boolean, bold: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) return add((node.nodeValue ?? "").replace(/\s+/g, " "), italic, bold);
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const name = element.localName.toLowerCase();
    if (SILENT.has(name)) return;
    // The way back and the sign itself, which the balloon already shows.
    if (name === "a" && (isBackLink(element) || (MARK.test(element.textContent?.trim() ?? "") && !followsText(element)))) return;
    const breaks = PARAGRAPHS.has(name);
    if (breaks) paragraphs.push([]);
    for (const child of element.childNodes) walk(child, italic || name === "i" || name === "em" || name === "cite", bold || name === "b" || name === "strong");
    if (breaks) paragraphs.push([]);
  };
  walk(note, false, false);
  return paragraphs.map(trimmed).filter((runs) => runs.length > 0);
}

/** Without the space around the paragraph, and what the sign leaves behind (". Text"). */
function trimmed(runs: NoteText[]): NoteText[] {
  const kept = runs.map((run) => ({ ...run }));
  while (kept[0]) {
    kept[0].text = kept[0].text.replace(/^[\s.):\]]+/, "");
    if (kept[0].text) break;
    kept.shift();
  }
  for (let last = kept.at(-1); last; last = kept.at(-1)) {
    last.text = last.text.trimEnd();
    if (last.text) break;
    kept.pop();
  }
  return kept;
}
