import type { BookCitation, BookSummary, Citation, CitationRequest, CitationStore, Styled } from "../contracts";

const styled = (text: string): Styled => ({ html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`, text });

/** A rough stand-in: the real rules of each style are in Rust. */
function format({ citation, style, quote, locator }: CitationRequest): Citation {
  const [author] = citation.authors;
  if (!author?.family.trim() || !citation.title.trim() || (style === "abnt" && !citation.year)) throw { code: "incomplete_citation" };
  const year = citation.year ?? "s.d.";
  const at = locator.kind === "pages" ? `, p. ${locator.first}` : locator.kind === "chapter" ? `, ${locator.title}` : "";
  return {
    quotation: styled(`“${quote}” (${author.family}, ${year}${at}).`),
    reference: styled(`${author.family}, ${author.given}. ${citation.title}. ${year}.`),
  };
}

export function sampleCitation(find: (id: string) => BookSummary | undefined): CitationStore {
  const saved = new Map<string, BookCitation>();
  return {
    getCitation: async (bookId, from, _to, printed) => {
      const book = find(bookId);
      if (!book) throw { code: "not_found" };
      const suggestion: BookCitation = {
        authors: book.author ? [{ family: "", given: book.author }] : [],
        title: book.title, subtitle: "", edition: null, place: "", publisher: "", year: null, firstSheet: null,
      };
      const sheet = book.format === "pdf" && !printed;
      const first = printed?.first ?? String(from.segment + 1);
      return {
        citation: saved.get(bookId) ?? suggestion,
        saved: saved.has(bookId),
        locator: book.format === "pdf" ? { kind: "pages", first, last: null } : { kind: "none" },
        sheet,
      };
    },
    saveCitation: async (bookId, citation) => void saved.set(bookId, citation),
    formatCitation: async (_bookId, request) => format(request),
  };
}
