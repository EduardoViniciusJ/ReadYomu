import type { Backend, BookSummary } from "../../contracts";
import { EPUB } from "../../vendor/foliate-js/epub.js";
import type { FoliateBook } from "../../vendor/foliate-js/view.js";
import type { BookLocator } from "../../contracts";
import type { FoliateTocItem } from "../../vendor/foliate-js/view.js";
import { type BookPages, estimatedPages, publisherPages } from "../pages";
import { offsetOf } from "../textMatch";
import { cleanCss, cleanMarkup } from "./clean";
import { epubPlaces, type Places, textPlaces } from "./places";
import { decodeText, paragraphsOf, sectionHtml, sectionsOf } from "./text";

/** About one chapter of text per section of a TXT. */
const TEXT_SECTION_CHARS = 50_000;

/** `blob:` URLs the app made for a book, revoked when the reader closes it. */
export class BlobUrls {
  #urls = new Set<string>();
  make(content: BlobPart, type: string): string {
    const url = URL.createObjectURL(new Blob([content], { type }));
    this.#urls.add(url);
    return url;
  }
  revoke(url: string) {
    if (this.#urls.delete(url)) URL.revokeObjectURL(url);
  }
  revokeAll() {
    for (const url of this.#urls) URL.revokeObjectURL(url);
    this.#urls.clear();
  }
}

/** A book ready for foliate, and how its sections relate to the text Rust has. */
export interface OpenBook {
  book: FoliateBook;
  places: Places;
  /** Null when the book has none. Reads the whole book if the publisher marked none; `stop` gives up. */
  pages(stop: () => boolean): Promise<BookPages | null>;
  /** The address of an image of the book, to revoke after showing it; null when the book has no such image. */
  image?(path: string): Promise<string | null>;
}

/**
 * The page where each link of `hrefs` lands, by link. With the publisher's pages, it is the
 * last one marked before that place; otherwise the estimated page there. Each section is read
 * once, only if a link points into it, and let go before the next.
 */
export async function pagesOf(book: FoliateBook, places: Places, pages: BookPages, hrefs: string[], stop: () => boolean) {
  const markers = pages.approximate ? [] : flatten(book.pageList ?? []);
  const wanted = new Map<number, string[]>();
  for (const href of [...markers.map((marker) => marker.href), ...hrefs]) {
    const target = book.resolveHref?.(href);
    if (!target || target.index < 0) continue;
    const list = wanted.get(target.index) ?? [];
    list.push(href);
    wanted.set(target.index, list);
  }
  const found = new Map<string, BookLocator>();
  for (const index of [...wanted.keys()].sort((a, b) => a - b)) {
    const doc = await book.sections[index]?.createDocument();
    if (stop()) return new Map<string, string>();
    const body = doc?.body;
    if (!doc || !body) continue;
    const text = body.textContent ?? "";
    for (const href of wanted.get(index) ?? []) {
      const anchor = book.resolveHref?.(href)?.anchor(doc);
      // A number is a page of a fixed layout: the start of the section.
      const offset =
        !anchor || typeof anchor === "number"
          ? 0
          : "startContainer" in anchor
            ? offsetOf(body, anchor.startContainer, anchor.startOffset)
            : offsetOf(body, anchor, 0);
      // Where the text starts: a page marked right before a heading is the heading's page.
      const start = offset + (text.slice(offset).length - text.slice(offset).trimStart().length);
      found.set(href, places.locate({ index, offset: start }));
    }
  }
  const before = (a: BookLocator, b: BookLocator) => a.segment < b.segment || (a.segment === b.segment && a.offset <= b.offset);
  const placed = markers.flatMap((marker) => {
    const at = found.get(marker.href);
    return at ? [{ marker, at }] : [];
  });
  const result = new Map<string, string>();
  for (const href of hrefs) {
    const at = found.get(href);
    if (!at) continue;
    const marker = placed.filter((item) => before(item.at, at)).at(-1)?.marker ?? null;
    const page = pages.approximate ? pages.at(at) : marker && pages.at(at, marker);
    if (page) result.set(href, page);
  }
  return result;
}

const flatten = (items: FoliateTocItem[]): FoliateTocItem[] => items.flatMap((item) => [item, ...flatten(item.subitems ?? [])]);

/** An EPUB read file by file from the backend; the book never sees a path on disk. */
export async function openEpub(backend: Backend, bookId: string, urls: BlobUrls): Promise<OpenBook> {
  const files = await backend.listBookFiles(bookId);
  const sizes = new Map(files.map((file) => [file.path, file.size]));
  const read = (path: string) => (sizes.has(path) ? backend.readBookFile(bookId, path) : null);
  const book = new EPUB({
    loadText: async (path) => {
      const bytes = await read(path);
      return bytes && new TextDecoder().decode(bytes);
    },
    loadBlob: async (path, type) => {
      const bytes = await read(path);
      return bytes && new Blob([bytes], { type });
    },
    getSize: (path) => sizes.get(path) ?? 0,
  });
  await book.init();
  if (book.transformTarget) cleanContent(book.transformTarget, urls);
  const places = epubPlaces(book.resources);
  const image = async (path: string) => {
    const type = book.resources.getItemByHref(path)?.mediaType ?? "";
    const bytes = type.startsWith("image/") ? await read(path) : null;
    if (!bytes) return null;
    // As on the page itself. Inside an <img> a drawing runs nothing and loads nothing, anyway.
    const content = type === "image/svg+xml" ? cleanMarkup(new TextDecoder().decode(bytes), type, () => "") : bytes;
    return urls.make(content, type);
  };
  return { book, places, image, pages: async (stop) => publisherPages(book.pageList) ?? (await countPages(book, places, stop)) };
}

/** Each page of a fixed layout is a picture, so its text says nothing about pages. */
async function countPages({ sections, rendition }: FoliateBook, places: Places, stop: () => boolean): Promise<BookPages | null> {
  if (rendition?.layout === "pre-paginated") return null;
  const lengths: number[] = [];
  for (const [index, section] of sections.entries()) {
    const { body } = await section.createDocument();
    if (stop()) return null;
    for (const script of body?.querySelectorAll("script") ?? []) script.remove();
    lengths[places.locate({ index, offset: 0 }).segment] = body?.textContent?.length ?? 0;
  }
  return estimatedPages(Array.from(lengths, (length) => length ?? 0));
}

/** Book scripts are never loaded, and every page and style sheet is cleaned before it becomes a `blob:`. */
function cleanContent(target: EventTarget, urls: BlobUrls) {
  target.addEventListener("load", (event) => {
    const { detail } = event as CustomEvent<{ isScript: boolean; allow: boolean }>;
    if (detail.isScript) detail.allow = false;
  });
  target.addEventListener("data", (event) => {
    const { detail } = event as CustomEvent<{ data: unknown; type: string }>;
    const { type } = detail;
    const styleUrl = (css: string) => urls.make(css, "text/css");
    if (type === "text/css") detail.data = asText(detail.data).then(cleanCss);
    else if (/html|xml|svg/.test(type)) detail.data = asText(detail.data).then((markup) => cleanMarkup(markup, type, styleUrl));
  });
}

async function asText(data: unknown): Promise<string> {
  const value = await data;
  return value instanceof Blob ? value.text() : String(value ?? "");
}

/** A TXT as a book foliate can show: sections of escaped paragraphs, no table of contents. */
export async function openText(backend: Backend, book: BookSummary, urls: BlobUrls): Promise<OpenBook> {
  const text = decodeText(await backend.readBookFile(book.id, ""));
  const sections = sectionsOf(paragraphsOf(text), TEXT_SECTION_CHARS);
  const pages = sections.map((paragraphs) => sectionHtml(paragraphs, book.title, book.language));
  const loaded = new Map<number, string>();
  const shown = {
    sections: pages.map((html, index) => ({
      id: `part-${index}`,
      linear: "yes",
      size: html.length,
      load: () => {
        const url = urls.make(html, "text/html");
        loaded.set(index, url);
        return url;
      },
      unload: () => urls.revoke(loaded.get(index) ?? ""),
      createDocument: () => new DOMParser().parseFromString(html, "text/html"),
    })),
    toc: [],
    metadata: { title: book.title, language: book.language ?? undefined },
    resolveHref: (href: string) => ({ index: Number(href.replace("part-", "")) || 0, anchor: () => 0 }),
    splitTOCHref: (href: string) => [href, null],
    getTOCFragment: (doc: Document, id: string) => doc.getElementById(id),
    isExternal: () => false,
  } as FoliateBook;
  return { book: shown, places: textPlaces(sections), pages: async () => estimatedPages([text.length]) };
}
