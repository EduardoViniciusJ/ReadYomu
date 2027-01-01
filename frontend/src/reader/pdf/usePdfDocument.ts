import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenPdf, PdfDocument, ReadBytes, ReadOcr } from "./engine";
import type { PageSize } from "./layout";

/** Opens the PDF and keeps the size of every page (the first page's until a page says otherwise). */
export function usePdfDocument(read: ReadBytes, loadEngine: () => Promise<OpenPdf>, onError: (reason: unknown) => void, readOcr?: ReadOcr) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const failed = useRef(onError);
  failed.current = onError;
  const ocr = useRef(readOcr);
  ocr.current = readOcr;

  useEffect(() => {
    let gone = false;
    let close = () => {};
    const fail = (reason: unknown) => {
      if (!gone) failed.current(reason);
    };
    (async () => {
      const open = await loadEngine();
      if (gone) return;
      const task = open(read, fail, async (index) => ocr.current?.(index) ?? null);
      close = () => void task.destroy();
      const opened = await task.promise;
      const first = await opened.page(0);
      if (gone) return;
      setSizes(Array.from({ length: opened.pageCount }, () => first.size));
      setDoc(opened);
    })().catch(fail);
    return () => {
      gone = true;
      close();
      setDoc(null);
      setSizes([]);
    };
  }, [read, loadEngine]);

  const setSize = useCallback((index: number, size: PageSize) => {
    setSizes((current) => {
      const old = current[index];
      if (!old || (old.width === size.width && old.height === size.height)) return current;
      const next = [...current];
      next[index] = size;
      return next;
    });
  }, []);
  return { doc, sizes, setSize };
}
