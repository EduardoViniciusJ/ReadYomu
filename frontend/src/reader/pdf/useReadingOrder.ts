import { useMemo, useRef } from "react";
import type { PdfPosition } from "./layout";
import { isUpright, type Piece, progressOf } from "./pieces";

/**
 * The order of reading of the places of the book, when the pages split or turned have one of
 * their own. It is the same function until that changes: a page measured late does not count.
 */
export function useReadingOrder(pieces: Piece[]): ((place: PdfPosition) => number) | undefined {
  const latest = useRef(pieces);
  latest.current = pieces;
  const arranged = useMemo(() => (pieces.every(isUpright) ? "" : pieces.map(({ page, turn, half }) => `${page}${half ?? ""}${turn}`).join()), [pieces]);
  return useMemo(() => (arranged ? (place: PdfPosition) => progressOf(latest.current, place) ?? 0 : undefined), [arranged]);
}
