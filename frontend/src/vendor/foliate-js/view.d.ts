// ReadYomu's own types for the parts of view.js the reader uses.

export interface FoliateTocItem {
  label: string;
  href: string;
  subitems?: FoliateTocItem[] | null;
}

/** What `<foliate-view>` opens: an EPUB from epub.js, or a book the app builds. */
export interface FoliateBook {
  sections: unknown[];
  toc?: FoliateTocItem[];
  dir?: string;
  metadata?: { title?: string; language?: string };
  transformTarget?: EventTarget;
  destroy?(): void;
}

export interface FoliateRelocate {
  fraction: number;
  cfi: string;
  tocItem?: { label?: string; href?: string } | null;
}

export interface FoliateView extends HTMLElement {
  book: FoliateBook;
  renderer: HTMLElement;
  open(book: FoliateBook): Promise<void>;
  init(options: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>;
  close(): void;
  goTo(target: string | number): Promise<unknown>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
}
