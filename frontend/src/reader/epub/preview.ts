// What a link inside an EPUB points to, to show over the page. Only plain text and the path of
// an image of the book come out of here: no markup of the book reaches the app's own page.
import type { FoliateBook } from "../../vendor/foliate-js/view.js";
import { loadsFromOutside } from "./clean";
import { footnoteOf, type NoteText } from "./footnotes";

export interface LinkPreview {
  paragraphs: NoteText[][];
  /** The image of a figure, as a path inside the book. */
  image: string | null;
}

/** About a screen of the balloon; the rest is one click away. */
export const PREVIEW_CHARS = 800;

const BLOCKS = new Set(["address", "article", "aside", "blockquote", "body", "br", "caption", "dd", "div", "dl", "dt", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table", "tbody", "tfoot", "thead", "tr", "ul"]);
const SILENT = new Set(["script", "style", "template", "head", "title", "iframe", "object"]);
const HEADINGS = "h1, h2, h3, h4, h5, h6";
/** The second one is inside a drawing. */
const IMAGES = "img, image";
const CELLS = new Set(["td", "th"]);

/** The place a link of a section points to; null when there is nothing to show. */
export async function previewOf(link: Element, href: string, book: FoliateBook): Promise<LinkPreview | null> {
  const note = await footnoteOf(link, href, book);
  if (note) return { paragraphs: note.paragraphs, image: null };
  const target = book.resolveHref?.(href);
  const section = target && book.sections[target.index];
  if (!section) return null;
  const doc = await section.createDocument();
  const found = target.anchor(doc);
  if (found === null || found === undefined || !doc.body) return null;
  const named = typeof found === "number" ? doc.body : "startContainer" in found ? elementOf(found.startContainer) : found;
  if (!named) return null;
  const element = markedBy(named, doc.body);
  const whole = figureOf(element);
  const paragraphs = whole ? textOf(whole, whole) : textOf(startOf(element, doc.body), doc.body);
  const image = whole && imageOf(whole, (path) => section.resolveHref?.(path) ?? null);
  return paragraphs.length > 0 || image ? { paragraphs, image } : null;
}

const elementOf = (node: Node) => (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement);

/** An empty mark names what comes right after it. */
function markedBy(element: Element, root: Element): Element {
  let marked = element;
  while (!marked.textContent?.trim() && !marked.matches(IMAGES) && !marked.querySelector(IMAGES)) {
    let next = after(marked, root);
    while (next && next.nodeType !== Node.ELEMENT_NODE && !next.nodeValue?.trim()) next = after(next, root);
    if (next?.nodeType !== Node.ELEMENT_NODE) break;
    marked = next as Element;
  }
  return marked;
}

/** The figure or table the element is in, or is; they are shown alone, without what comes after. */
function figureOf(element: Element): Element | null {
  const figure = element.closest("figure");
  if (figure) return figure;
  const isShort = (box: Element) => (box.textContent ?? "").length <= PREVIEW_CHARS;
  // Old books lay whole chapters out in a table.
  const table = element.closest("table");
  if (table && (table === element || isShort(table))) return table;
  // Without the right names: a small box with an image and little else.
  const box = element.closest(`${IMAGES}, div, p`);
  if (!box || box.matches(IMAGES)) return box;
  return box.querySelector(IMAGES) && !box.querySelector(HEADINGS) && isShort(box) ? box : null;
}

/** The block of the element: a mark in the middle of a paragraph shows it from the start. */
function startOf(element: Element, root: Element): Element {
  let start = element;
  while (!BLOCKS.has(start.localName)) {
    const parent = start.parentElement;
    if (!parent || parent === root || Array.from(parent.children).some((child) => BLOCKS.has(child.localName))) break;
    start = parent;
  }
  return start;
}

/** The first image, as a path in the book. One from anywhere else is none. */
function imageOf(figure: Element, resolve: (path: string) => string | null): string | null {
  const image = figure.matches(IMAGES) ? figure : figure.querySelector(IMAGES);
  const source = image && (image.getAttribute("src") ?? image.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? image.getAttribute("href"));
  return source && !loadsFromOutside(source) ? resolve(source.trim()) : null;
}

/** The text from `start` to the end of `root`, the next title of the same size or PREVIEW_CHARS. */
function textOf(start: Element, root: Element): NoteText[][] {
  const paragraphs: NoteText[][] = [[]];
  let left = PREVIEW_CHARS;
  let level: string | null = null;
  const breakLine = () => paragraphs.at(-1)?.length && paragraphs.push([]);
  const add = (raw: string, italic: boolean, bold: boolean) => {
    const line = paragraphs.at(-1) as NoteText[];
    const opens = line.length === 0 || line.at(-1)?.text.endsWith(" ");
    const text = opens ? raw.replace(/\s+/g, " ").trimStart() : raw.replace(/\s+/g, " ");
    if (!text) return true;
    line.push({ text: text.length > left ? `${text.slice(0, left).trimEnd()}…` : text, italic, bold });
    left -= text.length;
    return left >= 0;
  };
  /** False once there is nothing more to take. */
  const walk = (node: Node, italic: boolean, bold: boolean): boolean => {
    if (node.nodeType === Node.TEXT_NODE) return add(node.nodeValue ?? "", italic, bold);
    if (node.nodeType !== Node.ELEMENT_NODE) return true;
    const element = node as Element;
    const name = element.localName.toLowerCase();
    if (SILENT.has(name)) return true;
    const heading = element.matches(HEADINGS);
    if (heading) {
      // A smaller title is still part of this section.
      if (level && name <= level) return false;
      level ??= paragraphs.some((line) => line.length > 0) ? "h6" : name;
    }
    if (CELLS.has(name) && paragraphs.at(-1)?.length && !add(" · ", false, false)) return false;
    if (BLOCKS.has(name)) breakLine();
    const isItalic = italic || name === "i" || name === "em" || name === "cite";
    const isBold = bold || heading || name === "b" || name === "strong";
    for (const child of element.childNodes) if (!walk(child, isItalic, isBold)) return false;
    if (BLOCKS.has(name)) breakLine();
    return true;
  };
  for (let node: Node | null = start; node; node = after(node, root)) if (!walk(node, false, false)) break;
  return paragraphs.map(trimmed).filter((line) => line.length > 0);
}

/** What comes after the node and all it has inside, without leaving `root`. */
function after(node: Node, root: Element): Node | null {
  let from: Node | null = node;
  while (from && from !== root && !from.nextSibling) from = from.parentNode;
  return from && from !== root ? from.nextSibling : null;
}

function trimmed(line: NoteText[]): NoteText[] {
  const kept = [...line];
  while (kept.length > 0) {
    const last = kept[kept.length - 1] as NoteText;
    const text = last.text.trimEnd();
    if (text) {
      kept[kept.length - 1] = { ...last, text };
      break;
    }
    kept.pop();
  }
  return kept;
}
