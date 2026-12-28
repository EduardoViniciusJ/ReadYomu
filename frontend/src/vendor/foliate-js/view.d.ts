// ReadYomu's own types for the parts of view.js the reader uses.

export interface FoliateTocItem {
  label: string;
  href: string;
  subitems?: FoliateTocItem[] | null;
}

/** What `<foliate-view>` opens: an EPUB from epub.js, or a book the app builds. */
export interface FoliateBook {
  sections: {
    createDocument(): Document | Promise<Document>;
    linear?: string | null;
    /** A path written in the section, as a path of the book. */
    resolveHref?(href: string): string;
  }[];
  toc?: FoliateTocItem[];
  /** The printed pages the publisher marked. */
  pageList?: FoliateTocItem[] | null;
  rendition?: { layout?: string };
  /** The section of a link and where in it; null when the book has no such file. */
  resolveHref?(href: string): { index: number; anchor(doc: Document): Element | Range | number | null } | null;
  isExternal?(href: string): boolean;
  dir?: string;
  metadata?: { title?: string; language?: string };
  transformTarget?: EventTarget;
  destroy?(): void;
}

export interface FoliateRelocate {
  fraction: number;
  cfi: string;
  tocItem?: { label?: string; href?: string } | null;
  /** The last mark of `pageList` up to here. */
  pageItem?: FoliateTocItem | null;
  /** What is on screen. */
  range?: Range | null;
}

/** Draws over a page, outside the book's frame. Only `getClientRects` of a range is used. */
export interface FoliateOverlayer {
  add(key: string, range: Pick<Range, "getClientRects">, draw: (rects: DOMRect[]) => SVGElement): void;
  remove(key: string): void;
  hitTest(point: { x: number; y: number }): [string, unknown] | [];
}

/** The part that lays the pages out. A fixed-layout book has no `setStyles`. */
export interface FoliateRenderer extends HTMLElement {
  /** A fixed-layout book only tells `doc`. */
  getContents(): { index: number; doc: Document; overlayer?: FoliateOverlayer }[];
  goTo(target: { index: number; anchor?: (doc: Document) => Range | number }): Promise<void>;
  /** Turns to the page of the range, in the section on screen. */
  scrollToAnchor(anchor: Range): Promise<void>;
  setStyles?(css: string): void;
  focusView?(): void;
  /** What is on screen of the whole chapter, in pixels; only while scrolling. */
  start?: number;
  end?: number;
  viewSize?: number;
}

export interface FoliateView extends HTMLElement {
  book: FoliateBook;
  /** Exists after `open()`. */
  renderer?: FoliateRenderer;
  open(book: FoliateBook): Promise<void>;
  init(options: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>;
  close(): void;
  goTo(target: string | number): Promise<unknown>;
  goToFraction(fraction: number): Promise<void>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
  /** In the order of reading, whatever its direction. */
  prev(): Promise<void>;
  next(): Promise<void>;
  /** Progress where each section starts, and 1 at the end. */
  getSectionFractions(): number[];
  getCFI(index: number, range?: Range): string;
  resolveCFI(cfi: string): { index: number; anchor: (doc: Document) => Range };
}
