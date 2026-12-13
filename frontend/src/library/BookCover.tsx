import type { BookSummary } from "../contracts";

/** Same book, same look: the number depends only on the text. */
function pick(text: string, options: number): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  // The high bits are the well mixed ones.
  return (hash >>> 16) % options;
}

/** Drawn cover, decorative: the same text is always next to it. The parent sets the width. */
export function BookCover({ book, blank = false }: { book: BookSummary; blank?: boolean }) {
  return (
    <div aria-hidden="true" className="cover" data-tone={pick(book.id, 8)} data-pattern={blank ? 0 : pick(book.title, 3)}>
      {!blank && (
        <>
          <p className="cover-title">{book.title}</p>
          <p className="cover-author">{book.author}</p>
        </>
      )}
    </div>
  );
}
