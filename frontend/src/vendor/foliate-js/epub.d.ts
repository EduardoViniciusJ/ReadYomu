// ReadYomu's own types for the part of epub.js the reader uses.
import type { FoliateBook } from "./view.js";

export interface EpubLoader {
  loadText(path: string): Promise<string | null> | string | null;
  loadBlob(path: string, type?: string): Promise<Blob | null> | Blob | null;
  getSize(path: string): number;
}

export class EPUB implements FoliateBook {
  constructor(loader: EpubLoader);
  sections: FoliateBook["sections"];
  pageList?: FoliateBook["pageList"];
  rendition?: FoliateBook["rendition"];
  /** Exists after `init()`. */
  resources: { spine: { idref?: string | null }[]; getItemByID(id: string): unknown; getItemByHref(path: string): { mediaType?: string } | undefined };
  /** Exists after `init()`: events to change each file before it becomes a `blob:`. */
  transformTarget?: EventTarget;
  init(): Promise<this>;
}
