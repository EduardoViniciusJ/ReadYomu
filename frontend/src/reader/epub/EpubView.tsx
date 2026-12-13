import { useEffect, useRef } from "react";
import "../../vendor/foliate-js/view.js";
import type { FoliateRelocate, FoliateTocItem, FoliateView } from "../../vendor/foliate-js/view.js";
import { positionSaver } from "../position";
import type { BookViewControls, BookViewProps, TocItem } from "../types";
import { BlobUrls, openEpub, openText } from "./books";
import { protectPage } from "./protect";

const SAVE_DELAY_MS = 1000;
/** A chapter foliate cannot lay out (pure SVG, T10) would otherwise hang forever. */
const TIMEOUT_MS = 20_000;

/** EPUB and TXT through foliate-js, in a sandboxed iframe without scripts. */
export function EpubView(props: BookViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const { backend, book } = props;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const urls = new BlobUrls();
    const view = document.createElement("foliate-view") as FoliateView;
    const saver = positionSaver((position) => backend.saveReadingPosition(book.id, position), SAVE_DELAY_MS);
    let closed = false;
    const fail = () => {
      if (!closed) latest.current.onError("errorBookNotOpened");
    };
    const guard = (step: Promise<unknown>) => void withTimeout(step).catch(fail);
    const controls: BookViewControls = {
      goLeft: () => guard(view.goLeft()),
      goRight: () => guard(view.goRight()),
      goTo: (href) => guard(view.goTo(href)),
    };

    view.addEventListener("load", (event) => protectPage((event as CustomEvent<{ doc: Document }>).detail.doc, controls));
    // TODO(T19/T29): ask before opening a web link in the system browser; for now nothing opens.
    view.addEventListener("external-link", (event) => event.preventDefault());
    view.addEventListener("relocate", (event) => {
      const { fraction, cfi, tocItem } = (event as CustomEvent<FoliateRelocate>).detail;
      latest.current.onLocation({ progress: fraction, chapter: tocItem?.label?.trim() || null, tocHref: tocItem?.href ?? null });
      saver.push({ cfi, progress: fraction });
    });
    element.append(view);

    const open = async () => {
      const opened = book.format === "txt" ? openText(backend, book, urls) : openEpub(backend, book.id, urls);
      const [content, saved] = await Promise.all([opened, backend.getReadingPosition(book.id)]);
      if (closed) return;
      await withTimeout(view.open(content));
      await withTimeout(view.init({ lastLocation: saved?.cfi ?? null, showTextStart: true }));
      if (!closed) latest.current.onReady(tocOf(content.toc ?? []), controls);
    };
    open().catch((reason: unknown) => {
      if (!closed) latest.current.onError(isUnavailable(reason) ? "errorReaderUnavailable" : "errorBookNotOpened");
    });

    return () => {
      closed = true;
      saver.flush();
      view.close();
      view.remove();
      urls.revokeAll();
    };
  }, [backend, book]);

  return <div ref={host} className="reader-view min-h-0 flex-1" />;
}

function tocOf(items: FoliateTocItem[]): TocItem[] {
  return items.map(({ label, href, subitems }) => ({ label, href, subitems: subitems ? tocOf(subitems) : undefined }));
}

function isUnavailable(reason: unknown): boolean {
  return typeof reason === "object" && reason !== null && (reason as { code?: unknown }).code === "reader_unavailable";
}

function withTimeout<T>(step: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
    step.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
