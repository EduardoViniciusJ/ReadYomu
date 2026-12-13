// The only file that touches pdf.js. Loaded on demand, so the library screen does not pay for it.
import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  type PageViewport,
  type PDFPageProxy,
  TextLayer,
  VerbosityLevel,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { BundledData, DECODERS_URL } from "./bundledData";
import type { ByteRange } from "../../contracts";
import type { DrawTask, OpenPdf, PdfDocument, PdfPageHandle, ReadBytes } from "./engine";

// Served by the app itself: no CSP change (worker-src falls back to script-src 'self').
GlobalWorkerOptions.workerSrc = workerUrl;

/** pdf.js measures in points (1/72 in); the screen, in CSS pixels (1/96 in). */
const CSS_UNITS = 96 / 72;
const CHUNK = 1 << 17;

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

export const openPdf: OpenPdf = (read, onError) => {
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
    return wrapDocument(document);
  });
  return {
    promise,
    destroy: async () => {
      destroyed = true;
      await task?.destroy();
    },
  };
};

function wrapDocument(document: Awaited<ReturnType<typeof getDocument>["promise"]>): PdfDocument {
  return {
    pageCount: document.numPages,
    page: async (index) => wrapPage(await document.getPage(index + 1)),
  };
}

function wrapPage(page: PDFPageProxy): PdfPageHandle {
  const { width, height } = page.getViewport({ scale: CSS_UNITS });
  const drawing = new Set<Promise<void>>();
  return {
    size: { width, height },
    draw: (scale, canvas, textLayer) => {
      const task = draw(page, scale, canvas, textLayer);
      const settled = task.done.catch(() => {});
      drawing.add(settled);
      void settled.then(() => drawing.delete(settled));
      return task;
    },
    // pdf.js keeps a page's fonts and images while a drawing is pending, even a cancelled one.
    release: () => void Promise.all(drawing).then(() => page.cleanup()),
  };
}

function draw(
  page: PDFPageProxy,
  scale: number,
  canvas: HTMLCanvasElement | null,
  container: HTMLElement | null,
): DrawTask {
  const viewport = page.getViewport({ scale: scale * CSS_UNITS });
  const render = canvas && paint(page, viewport, canvas);
  let text: TextLayer | null = null;
  if (container) {
    container.replaceChildren();
    // pdf.css sizes the text from this; set through the CSSOM, which the CSP allows.
    container.style.setProperty("--total-scale-factor", String(viewport.scale));
    text = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
  }
  return {
    done: Promise.all([render?.promise, text?.render()]).then(() => undefined),
    cancel: () => {
      render?.cancel();
      text?.cancel();
    },
  };
}

function paint(page: PDFPageProxy, viewport: PageViewport, canvas: HTMLCanvasElement) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  return page.render({
    canvas,
    viewport,
    transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    // Annotations are painted, never interactive: no forms and no PDF JavaScript.
    annotationMode: AnnotationMode.ENABLE,
  });
}
