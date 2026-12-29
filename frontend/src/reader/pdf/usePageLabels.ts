// The page numbers a PDF declares for its sheets, to go with a selection.
import { useEffect, useRef } from "react";
import type { BookSelection } from "../types";
import type { PdfDocument } from "./engine";

/** Gives a function that adds to a selection what is printed on its first and last sheets. */
export function usePageLabels(doc: PdfDocument | null) {
  const labels = useRef<string[] | null>(null);
  useEffect(() => {
    let gone = false;
    labels.current = null;
    // A PDF without them, or with broken ones, is cited by the sheet.
    doc?.labels?.().then(
      (found) => {
        if (!gone) labels.current = found;
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [doc]);
  return (selection: BookSelection): BookSelection => {
    const anchor = selection.place?.anchor;
    if (!labels.current || !anchor || !("parts" in anchor)) return selection;
    const [first, last] = [anchor.parts[0], anchor.parts.filter((part) => part.end > part.start).at(-1)];
    if (!first || !last) return selection;
    return { ...selection, printed: { first: labels.current[first.page] ?? "", last: labels.current[last.page] ?? "" } };
  };
}
