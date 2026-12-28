import type { BookFormat, BookStatus, BookSummary } from "../contracts";

export type Sort = "recent" | "imported" | "title" | "author" | "progress";

/** What the reader chose to see. `"all"` turns a filter off. */
export interface Query {
  text: string;
  status: BookStatus | "all";
  language: string;
  format: BookFormat | "all";
  sort: Sort;
}

export const DEFAULT_QUERY: Query = { text: "", status: "all", language: "all", format: "all", sort: "recent" };

/** Lower case and without accents, so "memoria" finds "Memória". */
export function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function matcher(query: Query): (book: BookSummary) => boolean {
  const text = plain(query.text.trim());
  return (book) =>
    (query.status === "all" || book.status === query.status) &&
    (query.language === "all" || book.language === query.language) &&
    (query.format === "all" || book.format === query.format) &&
    (plain(book.title).includes(text) || plain(book.author ?? "").includes(text));
}

type Compare = (a: BookSummary, b: BookSummary) => number;

/** Books without an author or never opened go last. */
function comparer(sort: Sort, locale: string): Compare {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const byTitle: Compare = (a, b) => collator.compare(a.title, b.title);
  const orders: Record<Sort, Compare> = {
    title: byTitle,
    author: (a, b) =>
      Number(a.author === null) - Number(b.author === null) || collator.compare(a.author ?? "", b.author ?? ""),
    recent: (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0),
    imported: (a, b) => b.importedAt - a.importedAt,
    progress: (a, b) => b.progress - a.progress,
  };
  return (a, b) => orders[sort](a, b) || byTitle(a, b);
}

export function selectBooks(books: BookSummary[], query: Query, locale: string): BookSummary[] {
  return books.filter(matcher(query)).sort(comparer(query.sort, locale));
}

export function countByStatus(books: BookSummary[]): Record<Query["status"], number> {
  const counts = { all: books.length, unread: 0, reading: 0, finished: 0 };
  for (const book of books) counts[book.status] += 1;
  return counts;
}

/** Every book is on the shelf: no search and no filter. The order does not matter. */
export const showsAll = (query: Query) =>
  query.text.trim() === "" && query.status === "all" && query.language === "all" && query.format === "all";

/** How many books fit in "Continue reading". */
const MOST_TO_CONTINUE = 3;

/** The books in progress, the last opened first. */
export function booksToContinue(books: BookSummary[]): BookSummary[] {
  const reading = books.filter((book) => book.status === "reading" && book.lastOpenedAt !== null);
  return reading.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, MOST_TO_CONTINUE);
}

export function languagesOf(books: BookSummary[]): string[] {
  return [...new Set(books.flatMap((book) => book.language ?? []))].sort();
}

/** "inglês" for `en`. The tag comes from the book's file, so it may be invalid. */
export function languageName(tag: string, locale: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
