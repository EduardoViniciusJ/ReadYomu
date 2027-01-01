// What the PDF view needs from a PDF library. pdfjs.ts implements it; tests use a fake.
import type { ByteRange, OcrPage, PageRect } from "../../contracts";
import type { PageSize, PdfPosition } from "./layout";

/** Reads part of the PDF file. `end` may pass the end of the file. */
export type ReadBytes = (begin: number, end: number) => Promise<ByteRange>;

export interface DrawTask {
  done: Promise<void>;
  cancel(): void;
}

/** A link drawn on a page. */
export interface PdfLink {
  /** Where it is, in fractions of the page. */
  area: { left: number; top: number; width: number; height: number };
  /** A web address, or a way to find the place in the book. */
  target: string | (() => Promise<PdfPosition | null>);
}

/** An image on a page, as three corners (the fourth follows), in fractions of the page. */
export type ImageArea = [corner: [number, number], next: [number, number], opposite: [number, number]];

export interface PdfPageHandle {
  /** Size at zoom 1, in CSS pixels. */
  size: PageSize;
  /**
   * Draws the page at `scale` on `canvas`, its text layer (selection, hover) in `textLayer`, or both.
   * With an `area`, the canvas has only that part of the page.
   */
  draw(scale: number, canvas: HTMLCanvasElement | null, textLayer: HTMLElement | null, findImages?: boolean, area?: PageRect): DrawTask;
  /** Where its images are, once drawn on a canvas with `findImages`. */
  images?(): ImageArea[];
  links(): Promise<PdfLink[]>;
  /** Frees what the page holds; call after its canvas leaves the screen. */
  release(): void;
}

/** An entry of the PDF's own table of contents. */
export interface PdfOutlineItem {
  label: string;
  /** Null when the PDF points nowhere valid. */
  place: PdfPosition | null;
  items: PdfOutlineItem[];
}

export interface PdfDocument {
  pageCount: number;
  page(index: number): Promise<PdfPageHandle>;
  /** Empty when the PDF has none. */
  outline?(): Promise<PdfOutlineItem[]>;
  /** What is printed on each sheet, when the PDF declares it. */
  labels?(): Promise<string[] | null>;
}

export interface OpeningTask {
  promise: Promise<PdfDocument>;
  /** Stops the opening, or closes the document when it already opened. */
  destroy(): Promise<void>;
}

/** The text read from a page that is a picture; null for the others. Pages count from 0. */
export type ReadOcr = (index: number) => Promise<OcrPage | null>;

/** `onError` hears a read that fails after the document opened. */
export type OpenPdf = (read: ReadBytes, onError: (reason: unknown) => void, readOcr?: ReadOcr) => OpeningTask;
