import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { bridge } from "./bridge";
import type { Backend, BookSummary } from "./contracts";
import { ErrorBoundary } from "./ErrorBoundary";
import "./styles.css";

async function chooseBackend(): Promise<{ backend: Backend; startBook?: BookSummary }> {
  // Always false in production, so the sample books are left out of the build.
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(location.search);
    const book = params.get("book");
    if (book !== null) return (await import("./dev/sampleReader")).sampleReader(book);
    const pdf = params.get("pdf");
    if (pdf !== null) return (await import("./dev/samplePdf")).samplePdf(pdf);
    const count = params.get("books");
    if (count !== null) return { backend: (await import("./dev/sampleBackend")).sampleBackend(Number(count)) };
  }
  return { backend: bridge };
}

const root = document.getElementById("app");
if (root) {
  const { backend, startBook } = await chooseBackend();
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <App backend={backend} startBook={startBook} />
      </ErrorBoundary>
    </StrictMode>,
  );
}
