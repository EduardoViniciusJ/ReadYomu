import type { BookViewProps } from "./types";

/** Slot for the PDF view (T18), which replaces this file. */
export function PdfView({ t }: BookViewProps) {
  return <p className="m-auto p-6 text-muted">{t.comingSoon}</p>;
}
