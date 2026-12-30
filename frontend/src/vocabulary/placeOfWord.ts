import type { BookPlace } from "../reader/types";
import type { VocabWord } from "./contracts";

/** Where the reader goes for a word. In a PDF, `x` tells the half of a split sheet. */
export function placeOfWord({ segment, offset, anchor }: VocabWord): Omit<BookPlace, "quote"> {
  const cfi = "cfi" in anchor ? anchor.cfi : "";
  const across = "page" in anchor && anchor.x !== undefined ? { x: Math.round(anchor.x * 1000) } : {};
  return { segment, offset, cfi, ...across };
}
