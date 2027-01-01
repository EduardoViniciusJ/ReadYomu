// The only file that touches pdf.js. Loaded on demand, so the library screen does not pay for it.
import { areasOf } from "./darkImages";
import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  type PageViewport,
  type PDFDocumentProxy,
  type PDFPageProxy,
  TextLayer,
  VerbosityLevel,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { BundledData, DECODERS_URL } from "./bundledData";
import { placeInPage } from "./destination";
import type { ByteRange, OcrPage, PageRect } from "../../contracts";
import type { DrawTask, OpenPdf, PdfDocument, PdfLink, PdfOutlineItem, PdfPageHandle, ReadBytes, ReadOcr } from "./engine";
import type { PdfPosition } from "./layout";
import { fitSingles, OCR_FONT, ocrTextContent, type OcrViewport } from "./ocrText";

// Served by the app itself: no CSP change (worker-src falls back to script-src 'self').
GlobalWorkerOptions.workerSrc = workerUrl;

/** pdf.js measures in points (1/72 in); the screen, in CSS pixels (1/96 in). */
const CSS_UNITS = 96 / 72;
const CHUNK = 1 << 17;
const WHOLE: PageRect = { x: 0, y: 0, w: 1, h: 1 };
/** A table of contents is far shorter; past this, the PDF is not one to trust. */
const MAX_OUTLINE_ITEMS = 2000;

/** Asks the backend for the parts of the file pdf.js needs, one range at a time. */
class BookRange extends PDFDataRangeTransport {
  constructor(
    first: ByteRange,
    private readonly read: ReadBytes,
    private readonly fail: (reason: unknown) => void,
  ) {
    super(first.size, first.bytes);
  }

  override requestDataRange(begin: number, end: number) {
    this.read(begin, end).then((range) => this.onDataRange(begin, range.bytes), this.fail);
  }
}

const OPTIONS = {
  rangeChunkSize: CHUNK,
  // Read only what is on screen, instead of the whole file in the background.
  disableAutoFetch: true,
  disableStream: true,
  // T10: no WebAssembly (the CSP blocks it); pdf.js falls back to its JavaScript decoders.
  useWasm: false,
  wasmUrl: DECODERS_URL,
  BinaryDataFactory: BundledData,
  verbosity: import.meta.env.DEV ? VerbosityLevel.WARNINGS : VerbosityLevel.ERRORS,
};

export const openPdf: OpenPdf = (read, onError, readOcr) => {
  let rejectOpening: (reason: unknown) => void = () => {};
  const failure = new Promise<never>((_, reject) => (rejectOpening = reject));
  failure.catch(() => {});
  const failed = (reason: unknown) => {
    rejectOpening(reason);
    onError(reason);
  };
  let task: ReturnType<typeof getDocument> | null = null;
  let destroyed = false;

  const promise = read(0, CHUNK).then(async (first) => {
    if (destroyed) throw new Error("destroyed");
    const whole = first.bytes.length >= first.size;
    task = getDocument(whole ? { ...OPTIONS, data: first.bytes } : { ...OPTIONS, range: new BookRange(first, read, failed) });
    const document = await Promise.race([task.promise, failure]);
    return wrapDocument(document, readOcr);
  });
  return {
    promise,
    destroy: async () => {
      destroyed = true;
      await task?.destroy();
    },
  };
};

function wrapDocument(document: PDFDocumentProxy, readOcr?: ReadOcr): PdfDocument {
  return {
    pageCount: document.numPages,
    page: async (index) => wrapPage(document, await document.getPage(index + 1), readOcr && (() => readOcr(index))),
    labels: () => document.getPageLabels(),
    outline: async () => outlineOf(document, (await document.getOutline()) ?? [], { left: MAX_OUTLINE_ITEMS }),
  };
}

interface OutlineNode {
  title: string;
  dest: LinkAnnotation["dest"];
  items: OutlineNode[];
}

async function outlineOf(document: PDFDocumentProxy, nodes: OutlineNode[], budget: { left: number }): Promise<PdfOutlineItem[]> {
  const kept = nodes.slice(0, Math.max(budget.left, 0));
  budget.left -= kept.length;
  return Promise.all(
    kept.map(async ({ title, dest, items }) => ({
      label: title,
      place: dest ? await placeOf(document, dest) : null,
      items: await outlineOf(document, items ?? [], budget),
    })),
  );
}

function wrapPage(document: PDFDocumentProxy, page: PDFPageProxy, readOcr?: () => Promise<OcrPage | null>): PdfPageHandle {
  const { width, height } = page.getViewport({ scale: CSS_UNITS });
  const drawing = new Set<Promise<void>>();
  return {
    size: { width, height },
    draw: (scale, canvas, textLayer, findImages = false, area = WHOLE) => {
      const task = draw(page, scale, canvas, textLayer, findImages, area, readOcr);
      const settled = task.done.catch(() => {});
      drawing.add(settled);
      void settled.then(() => drawing.delete(settled));
      return task;
    },
    images: () => areasOf(page.imageCoordinates as ArrayLike<number> | null),
    links: () => linksOf(document, page),
    // pdf.js keeps a page's fonts and images while a drawing is pending, even a cancelled one.
    release: () => void Promise.all(drawing).then(() => page.cleanup()),
  };
}

/** What pdf.js tells about a link. It leaves `url` out when the address is not a safe one. */
interface LinkAnnotation {
  subtype?: string;
  rect: number[];
  url?: string;
  dest?: string | unknown[] | null;
}

async function linksOf(document: PDFDocumentProxy, page: PDFPageProxy): Promise<PdfLink[]> {
  const annotations = (await page.getAnnotations()) as LinkAnnotation[];
  const viewport = page.getViewport({ scale: 1 });
  return annotations.flatMap(({ subtype, rect, url, dest }) => {
    if (subtype !== "Link" || (!url && !dest)) return [];
    const [left = 0, bottom = 0, right = 0, top = 0] = rect;
    const [x1 = 0, y1 = 0] = viewport.convertToViewportPoint(left, bottom) as number[];
    const [x2 = 0, y2 = 0] = viewport.convertToViewportPoint(right, top) as number[];
    const area = {
      left: Math.min(x1, x2) / viewport.width,
      top: Math.min(y1, y2) / viewport.height,
      width: Math.abs(x2 - x1) / viewport.width,
      height: Math.abs(y2 - y1) / viewport.height,
    };
    return [{ area, target: url ?? (() => placeOf(document, dest)) }];
  });
}

/** A destination is `[page, { name: "XYZ" }, left, top, zoom]`, or the name of one. Null if the PDF has it wrong. */
async function placeOf(document: PDFDocumentProxy, dest: LinkAnnotation["dest"]): Promise<PdfPosition | null> {
  try {
    const [target, kind, ...numbers] = (typeof dest === "string" ? await document.getDestination(dest) : dest) ?? [];
    const index = typeof target === "number" ? target : await document.getPageIndex(target as Parameters<typeof document.getPageIndex>[0]);
    if (index < 0 || index >= document.numPages) return null;
    const name = (kind as { name?: string } | undefined)?.name ?? "";
    if (!numbers.some((number) => typeof number === "number")) return { page: index, offset: 0 };
    const viewport = (await document.getPage(index + 1)).getViewport({ scale: 1 });
    return { page: index, ...placeInPage(name, numbers, viewport) };
  } catch {
    return null;
  }
}

function draw(
  page: PDFPageProxy,
  scale: number,
  canvas: HTMLCanvasElement | null,
  container: HTMLElement | null,
  findImages: boolean,
  area: PageRect,
  readOcr?: () => Promise<OcrPage | null>,
): DrawTask {
  const viewport = page.getViewport({ scale: scale * CSS_UNITS });
  const render = canvas && paint(page, viewport, canvas, findImages, area);
  const text = container && writeText(page, viewport, container, readOcr);
  return {
    done: Promise.all([render?.promise, text?.done]).then(() => undefined),
    cancel: () => {
      render?.cancel();
      text?.cancel();
    },
  };
}

/** The text of the PDF or, in a page that is a picture, the one read from it. */
function writeText(page: PDFPageProxy, viewport: PageViewport, container: HTMLElement, readOcr?: () => Promise<OcrPage | null>): DrawTask {
  let layer: TextLayer | null = null;
  let cancelled = false;
  container.replaceChildren();
  // pdf.css sizes the text from this; set through the CSSOM, which the CSP allows.
  container.style.setProperty("--total-scale-factor", String(viewport.scale));
  const write = async () => {
    // Without it, the page still has the text of the PDF, if any.
    const read = readOcr ? await readOcr().catch(() => null) : null;
    if (cancelled) throw new Error("cancelled");
    container.toggleAttribute("data-ocr", read !== null);
    const content = read && ocrTextContent(read, viewport as OcrViewport);
    layer = new TextLayer({ textContentSource: content ?? page.streamTextContent(), container, viewport });
    await layer.render();
    if (content) fitSingles(layer.textDivs, content.items, textMeasurer());
  };
  return {
    done: write(),
    cancel: () => {
      cancelled = true;
      layer?.cancel();
    },
  };
}

/** Of the font of the text read from pictures. */
function textMeasurer(): (text: string, size: number) => number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return () => 0;
  // Any size will do: the width grows with it.
  context.font = `100px ${OCR_FONT}`;
  return (text, size) => (context.measureText(text).width * size) / 100;
}

function paint(page: PDFPageProxy, viewport: PageViewport, canvas: HTMLCanvasElement, recordImages: boolean, area: PageRect) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * area.w * ratio);
  canvas.height = Math.floor(viewport.height * area.h * ratio);
  const [left, top] = [-area.x * viewport.width * ratio, -area.y * viewport.height * ratio];
  return page.render({
    canvas,
    viewport,
    recordImages,
    transform: ratio === 1 && area === WHOLE ? undefined : [ratio, 0, 0, ratio, left, top],
    // Annotations are painted, never interactive: no forms and no PDF JavaScript.
    annotationMode: AnnotationMode.ENABLE,
  });
}
