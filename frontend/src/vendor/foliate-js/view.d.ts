// ReadYomu's own types for the parts of view.js the reader uses.

export interface FoliateTocItem {
  label: string;
  href: string;
  subitems?: FoliateTocItem[] | null;
}

/** What `<foliate-view>` opens: an EPUB from epub.js, or a book the app builds. */
export interface FoliateBook {
  sections: { createDocument(): Document | Promise<Document> }[];
  toc?: FoliateTocItem[];
  /** The printed pages the publisher marked. */
  pageList?: FoliateTocItem[] | null;
  rendition?: { layout?: string };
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

/** The part that lays the pages out. A fixed-layout book has no `setStyles`. */
export interface FoliateRenderer extends HTMLElement {
  getContents(): { index: number; doc: Document }[];
  goTo(target: { index: number; anchor?: (doc: Document) => Range | number }): Promise<void>;
  setStyles?(css: string): void;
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
}
