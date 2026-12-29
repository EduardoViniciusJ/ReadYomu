// The fields of the window as typed, and what goes to Rust from them.
import type { BookCitation, CitationAuthor, CitationStyle, Locator, PrintedPages } from "../../contracts";

export interface CitationForm {
  authors: CitationAuthor[];
  title: string;
  subtitle: string;
  edition: string;
  place: string;
  publisher: string;
  year: string;
  firstSheet: string;
}

export interface PageForm {
  first: string;
  last: string;
  chapter: string;
}

const STYLE_KEY = "citation-style";
const shown = (value: number | null) => (value === null ? "" : String(value));

export function formOf(citation: BookCitation): CitationForm {
  const { authors, edition, year, firstSheet } = citation;
  return {
    ...citation,
    // Always one line to type in.
    authors: authors.length > 0 ? authors : [{ family: "", given: "" }],
    edition: shown(edition),
    year: shown(year),
    firstSheet: shown(firstSheet),
  };
}

/** A number half typed is not known yet: nothing typed is ever refused. */
function numberIn(text: string, least: number, most: number): number | null {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  return value >= least && value <= most ? value : null;
}

export function citationOf(form: CitationForm): BookCitation {
  return {
    ...form,
    authors: form.authors.filter(({ family, given }) => family.trim() || given.trim()),
    edition: numberIn(form.edition, 1, 999),
    year: numberIn(form.year, 1000, 2999),
    firstSheet: numberIn(form.firstSheet, 1, 100_000),
  };
}

export function pageFormOf(locator: Locator): PageForm {
  if (locator.kind === "pages") return { first: locator.first, last: locator.last ?? "", chapter: "" };
  return { first: "", last: "", chapter: locator.kind === "chapter" ? locator.title : "" };
}

export function locatorOf({ first, last, chapter }: PageForm): Locator {
  if (first.trim()) return { kind: "pages", first: first.trim(), last: last.trim() || null };
  return chapter.trim() ? { kind: "chapter", title: chapter.trim() } : { kind: "none" };
}

/** The pages counted from the sheet the user says is page 1; null before it. */
export function pagesFrom(sheets: [number, number], firstSheet: string): PageForm | null {
  const first = numberIn(firstSheet, 1, 100_000);
  if (first === null || sheets[0] < first) return null;
  const [start, end] = sheets.map((sheet) => String(sheet - first + 1)) as [string, string];
  return { first: start, last: end === start ? "" : end, chapter: "" };
}

/** With no sheet to count from: what the PDF prints, or else its sheets, flagged as such. */
export function pagesAsFound(printed: PrintedPages | null, sheets: [number, number]): { page: PageForm; sheet: boolean } {
  const named = printed !== null && printed.first.trim() !== "" && printed.last.trim() !== "";
  const [first, last] = named ? [printed.first, printed.last] : (sheets.map(String) as [string, string]);
  return { page: { first, last: last === first ? "" : last, chapter: "" }, sheet: !named };
}

export function lastStyle(): CitationStyle {
  return localStorage.getItem(STYLE_KEY) === "apa" ? "apa" : "abnt";
}

export function rememberStyle(style: CitationStyle) {
  localStorage.setItem(STYLE_KEY, style);
}
