import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import type { Backend, BookSummary, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { SidePanel } from "./SidePanel";
import { TopBar } from "./TopBar";
import type { BookLocation, BookViewControls, BookViewProps, TocItem } from "./types";
import { BOOK_VIEWS } from "./views";

interface ReaderProps {
  backend: Backend;
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  onClose: () => void;
  /** Tests inject fake views. */
  views?: Record<BookSummary["format"], ComponentType<BookViewProps>>;
}

/** The reader frame: the same bar, panel and keys for every format; the view comes from BOOK_VIEWS. */
export function Reader({ backend, book, language, t, onClose, views = BOOK_VIEWS }: ReaderProps) {
  const [toc, setToc] = useState<TocItem[] | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const controls = useRef<BookViewControls | null>(null);
  const View = views[book.format];

  const onReady = useCallback((items: TocItem[], next: BookViewControls) => {
    controls.current = next;
    setToc(items);
  }, []);
  useArrowKeys(controls);

  return (
    <div className="flex h-screen flex-col bg-base-100 text-base-content">
      <TopBar
        title={book.title}
        chapter={location?.chapter ?? null}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen(!panelOpen)}
        onClose={onClose}
        t={t}
      />
      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-w-0 flex-1 flex-col">
          {error && (
            <p role="alert" className="px-6 pt-4 text-error">
              {t[error]}
            </p>
          )}
          {!toc && !error && <p className="absolute inset-x-0 top-4 text-center text-sm text-muted">{t.openingBook}</p>}
          <View backend={backend} book={book} t={t} onReady={onReady} onLocation={setLocation} onError={setError} />
          <footer className="flex h-8 shrink-0 items-center justify-center text-xs text-muted">
            {location && (
              <span role="status" aria-label={t.progress}>
                {new Intl.NumberFormat(language, { style: "percent" }).format(location.progress)}
              </span>
            )}
          </footer>
        </main>
        {panelOpen && (
          <SidePanel toc={toc} currentHref={location?.tocHref ?? null} onGoTo={(href) => controls.current?.goTo(href)} t={t} />
        )}
      </div>
    </div>
  );
}

/** Left and right arrows turn the page, unless a control that uses them has the focus. */
function useArrowKeys(controls: { current: BookViewControls | null }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || usesArrows(event.target)) return;
      if (event.key === "ArrowLeft") controls.current?.goLeft();
      else if (event.key === "ArrowRight") controls.current?.goRight();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [controls]);
}

function usesArrows(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=tablist]") !== null;
}
