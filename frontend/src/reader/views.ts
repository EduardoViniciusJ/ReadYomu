import type { ComponentType } from "react";
import type { BookFormat } from "../contracts";
import { EpubView } from "./epub/EpubView";
import { PdfView } from "./PdfView";
import type { BookViewProps } from "./types";

/** One view per format, inside the same reader frame. A TXT opens as a simple EPUB. */
export const BOOK_VIEWS: Record<BookFormat, ComponentType<BookViewProps>> = {
  epub: EpubView,
  txt: EpubView,
  pdf: PdfView,
};
