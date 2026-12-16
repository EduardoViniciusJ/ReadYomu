import type { BookLocator } from "../contracts";
import type { FoliateTocItem } from "../vendor/foliate-js/view.js";

/** The same rule as the reading statistics in Rust. */
const CHARS_PER_PAGE = 1500;

/** The pages of an EPUB or a TXT, which do not come from the screen. */
export interface BookPages {
  /** Whether the app estimated them. */
  approximate: boolean;
  last: string;
  /** The page of a point of the book. `marker` is the publisher's page foliate found there. */
  at(point: BookLocator, marker?: FoliateTocItem | null): string | null;
  /** Where a page starts; null if the book does not have it. */
  find(typed: string): { page: string; target: string | BookLocator } | null;
}

/** The whole number typed, from 1 to `last`; null for anything else. */
export function pageNumber(typed: string, last: number): number | null {
  const page = /^\s*\d+\s*$/.test(typed) ? Number(typed) : 0;
  return page >= 1 && page <= last ? page : null;
}

/** The printed pages the publisher marked: the numbers may be roman or skip some. */
export function publisherPages(list: FoliateTocItem[] | null | undefined): BookPages | null {
  const flatten = (items: FoliateTocItem[]): FoliateTocItem[] => items.flatMap((item) => [item, ...flatten(item.subitems ?? [])]);
  const marked = flatten(list ?? []).filter(({ label, href }) => label?.trim() && href);
  const last = marked.at(-1);
  if (!last) return null;
  const name = ({ label }: FoliateTocItem) => label.trim();
  return {
    approximate: false,
    last: name(last),
    at: (_, marker) => marker?.label?.trim() || null,
    find: (typed) => {
      const wanted = typed.trim().toLowerCase();
      const found = marked.find((item) => name(item).toLowerCase() === wanted);
      return found ? { page: name(found), target: found.href } : null;
    },
  };
}

/** Pages by the size of the text, given the UTF-16 units in each segment: the size of the letters does not matter. */
export function estimatedPages(lengths: number[]): BookPages | null {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return null;
  const count = Math.ceil(total / CHARS_PER_PAGE);
  return {
    approximate: true,
    last: String(count),
    at: ({ segment, offset }) => {
      const before = lengths.slice(0, segment).reduce((sum, length) => sum + length, 0);
      return String(Math.min(Math.floor((before + offset) / CHARS_PER_PAGE) + 1, count));
    },
    find: (typed) => {
      const page = pageNumber(typed, count);
      if (page === null) return null;
      let offset = (page - 1) * CHARS_PER_PAGE;
      let segment = 0;
      while (offset >= (lengths[segment] ?? Infinity)) offset -= lengths[segment++] ?? 0;
      return { page: String(page), target: { segment, offset } };
    },
  };
}
