// What the PDF view needs from a PDF library. pdfjs.ts implements it; tests use a fake.
import type { ByteRange } from "../../contracts";
import type { PageSize } from "./layout";

/** Reads part of the PDF file. `end` may pass the end of the file. */
export type ReadBytes = (begin: number, end: number) => Promise<ByteRange>;

export interface DrawTask {
  done: Promise<void>;
  cancel(): void;
}

export interface PdfPageHandle {
  /** Size at zoom 1, in CSS pixels. */
  size: PageSize;
  /** Draws the page at `scale` on `canvas`, its text layer (selection, hover) in `textLayer`, or both. */
  draw(scale: number, canvas: HTMLCanvasElement | null, textLayer: HTMLElement | null): DrawTask;
  /** Frees what the page holds; call after its canvas leaves the screen. */
  release(): void;
}

export interface PdfDocument {
  pageCount: number;
  page(index: number): Promise<PdfPageHandle>;
}

export interface OpeningTask {
  promise: Promise<PdfDocument>;
  /** Stops the opening, or closes the document when it already opened. */
  destroy(): Promise<void>;
}

/** `onError` hears a read that fails after the document opened. */
export type OpenPdf = (read: ReadBytes, onError: (reason: unknown) => void) => OpeningTask;
