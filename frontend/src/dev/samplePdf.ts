// Development only: main.tsx loads this file behind `import.meta.env.DEV`, so no
// production build has it. Opens a PDF served by Vite, read in pieces through HTTP
// ranges, the way the Rust command will serve it. Big PDFs stay out of
// the repository: put one under frontend/dev-books/ (git-ignored) and open
// http://127.0.0.1:1420/?pdf=/dev-books/book.pdf
import type { Backend, BookSummary } from "../contracts";
import { sampleBackend } from "./sampleBackend";

/** Every read, for measuring how much of the file a session needed. */
export const pdfReads: { begin: number; end: number; ms: number }[] = [];

async function readRange(url: string, begin: number, end: number) {
  const started = performance.now();
  const response = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` } });
  if (!response.ok) throw { code: "reader_unavailable" };
  const bytes = new Uint8Array(await response.arrayBuffer());
  const total = response.headers.get("Content-Range")?.split("/")[1];
  pdfReads.push({ begin, end: begin + bytes.length, ms: performance.now() - started });
  return { size: total ? Number(total) : bytes.length, bytes };
}

export function samplePdf(url: string): { backend: Backend; startBook: BookSummary } {
  const backend: Backend = { ...sampleBackend(0), readBookRange: (_id, begin, end) => readRange(url, begin, end) };
  const title = decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));
  const book: BookSummary = {
    id: "sample-pdf",
    title,
    author: null,
    language: null,
    format: "pdf",
    status: "reading",
    progress: 0,
    lastOpenedAt: null,
    importedAt: 0,
    pageCount: null,
  };
  // Lets the measurements read the requests from the browser console.
  Object.assign(globalThis, { pdfReads });
  return { backend, startBook: book };
}
