import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Backend, BookSummary, ReadingSettings, SearchHit, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { inOrder } from "./position";
import { SearchPanel } from "./SearchPanel";
import { SidePanel } from "./SidePanel";
import { TopBar } from "./TopBar";
import type { BookLocation, BookViewControls, BookViewProps, TocItem } from "./types";
import { BOOK_VIEWS } from "./views";

interface ReaderProps {
  backend: Backend;
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  /** As saved; from here on, the reader changes them. */
  settings: ReadingSettings;
  onClose: () => void;
  /** Tests inject fake views. */
  views?: Record<BookSummary["format"], ComponentType<BookViewProps>>;
}

/** The reader frame: the same bar, panel and keys for every format; the view comes from BOOK_VIEWS. */
export function Reader({ backend, book, language, t, settings: saved, onClose, views = BOOK_VIEWS }: ReaderProps) {
  const [toc, setToc] = useState<TocItem[] | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [panel, setPanel] = useState<"toc" | "search" | null>("toc");
  const { settings, changeSettings, settingsError } = useSettings(backend, saved);
  const shownError = error ?? settingsError;
  const controls = useRef<BookViewControls | null>(null);
  const View = views[book.format];

  const onReady = useCallback((items: TocItem[], next: BookViewControls) => {
    controls.current = next;
    setToc(items);
  }, []);
  useArrowKeys(controls);

  const showPanel = (next: "toc" | "search" | null) => {
    if (panel === "search") controls.current?.clearMark();
    setPanel(next);
  };
  const toggle = (which: "toc" | "search") => () => showPanel(panel === which ? null : which);
  const showHit = (hit: SearchHit, occurrence: number) => controls.current?.show(hit, occurrence);

  return (
    <div className="flex h-screen flex-col bg-base-100 text-base-content">
      <TopBar
        title={book.title}
        chapter={location?.chapter ?? null}
        panelOpen={panel === "toc"}
        onTogglePanel={toggle("toc")}
        searchOpen={panel === "search"}
        onToggleSearch={toggle("search")}
        format={book.format}
        settings={settings}
        onSettings={changeSettings}
        onClose={onClose}
        t={t}
      />
      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-w-0 flex-1 flex-col">
          {shownError && (
            <p role="alert" className="px-6 pt-4 text-error">
              {t[shownError]}
            </p>
          )}
          {!toc && !error && <p className="absolute inset-x-0 top-4 text-center text-sm text-muted">{t.openingBook}</p>}
          <View
            backend={backend}
            book={book}
            t={t}
            settings={settings}
            onSettings={changeSettings}
            onReady={onReady}
            onLocation={setLocation}
            onError={setError}
          />
          <footer className="flex h-8 shrink-0 items-center justify-center text-xs text-muted">
            {location && (
              <span role="status" aria-label={t.progress}>
                {new Intl.NumberFormat(language, { style: "percent" }).format(location.progress)}
              </span>
            )}
          </footer>
        </main>
        {panel === "search" && <SearchPanel backend={backend} book={book} onShow={showHit} onClose={() => showPanel(null)} t={t} />}
        {panel === "toc" && (
          <SidePanel toc={toc} currentHref={location?.tocHref ?? null} onGoTo={(href) => controls.current?.goTo(href)} t={t} />
        )}
      </div>
    </div>
  );
}

/** The page changes at once; the disk follows. Only the last failure matters, so a new change clears it. */
function useSettings(backend: Backend, saved: ReadingSettings) {
  const [settings, setSettings] = useState(saved);
  const [settingsError, setSettingsError] = useState<MessageKey | null>(null);
  const save = useMemo(() => inOrder((next: ReadingSettings) => backend.setReadingSettings(next)), [backend]);
  const changeSettings = useCallback(
    (next: ReadingSettings) => {
      setSettings(next);
      setSettingsError(null);
      save(next).catch((reason: unknown) => setSettingsError(errorKey(reason)));
    },
    [save],
  );
  return { settings, changeSettings, settingsError };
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
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=tablist], [role=dialog]") !== null;
}
