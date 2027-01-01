import { LibraryIcon, PlusIcon, XIcon } from "lucide-react";
import { type ReactNode, type RefObject, useDeferredValue, useMemo, useRef } from "react";
import { Button } from "../components/ui/button";
import type { Backend, BookSummary, Collection, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import type { OcrStore } from "../ocr/OcrNotice";
import { OcrPanel } from "../ocr/OcrPanel";
import type { StartAt } from "../reader/types";
import type { BookActions } from "./BookMenu";
import { BookShelf, type View } from "./BookShelf";
import { ContinueReading } from "./ContinueReading";
import { ImportPanel } from "./ImportPanel";
import { booksToContinue, languagesOf, type Query, selectBooks, showsAll } from "./query";
import { InsideBooks, SearchInside } from "./search/InsideBooks";
import { SearchField } from "./search/SearchField";
import type { LibrarySearch } from "./search/useLibrarySearch";
import { SHELVES } from "./shelves";
import { Toolbar } from "./Toolbar";
import type { Imports } from "./useImports";

interface ShelfPageProps {
  backend: Pick<Backend, "getReadingStats"> & OcrStore;
  /** Every book of the library; `null` while it is not known. */
  books: BookSummary[] | null;
  /** The one on the screen, in the place of a shelf. */
  collection: Collection | undefined;
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  onClear: () => void;
  view: View;
  onView: (change: Partial<View>) => void;
  search: LibrarySearch;
  /** The search field, for the shortcut. */
  field: RefObject<HTMLInputElement | null>;
  imports: Imports;
  onImport: () => void;
  onExportNotes: () => void;
  onOpen: (book: BookSummary, at?: StartAt) => void;
  actions: BookActions;
  /** The book whose details are open. */
  selectedId: string | null;
  problem: MessageKey | null;
  language: UiLanguage;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu: ReactNode;
}

/** The books. The search stays on top; everything else scrolls together. */
export function ShelfPage(props: ShelfPageProps) {
  const { backend, books, collection, query, onQuery, onClear, view, onView, search, field, imports, onImport, onExportNotes, onOpen, actions, selectedId, problem, language, t, menu } = props;
  const scroller = useRef<HTMLDivElement>(null);
  // Typing stays smooth while a long list catches up.
  const shownQuery = useDeferredValue(query);
  const all = useMemo(() => books ?? [], [books]);
  const onShelf = useMemo(() => {
    const ids = collection && new Set(collection.bookIds);
    return ids ? all.filter(({ id }) => ids.has(id)) : all;
  }, [all, collection]);
  const found = useMemo(() => selectBooks(onShelf, shownQuery, language), [onShelf, shownQuery, language]);
  const inProgress = useMemo(() => booksToContinue(all), [all]);
  const typed = query.text.trim() !== "";

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* The same place for a scroll bar as below, so the sides line up. */}
      <header className="flex items-center gap-3 overflow-hidden px-8 pt-5.5 pb-4 [scrollbar-gutter:stable]">
        {menu}
        <SearchField field={field} text={query.text} onText={(text) => onQuery({ text })} onSearch={search.search} t={t} />
        <AddBooks onClick={onImport} t={t} />
      </header>
      {/* Focusable, so the arrow and page keys scroll it. The scroll bar always takes its
          place: if it came and went, the covers would change size with it, and that could
          bring it back, in an endless loop. */}
      <div ref={scroller} tabIndex={0} role="region" aria-label={t.library} className="min-h-0 flex-1 overflow-y-scroll -outline-offset-2">
        <div className="flex min-h-full flex-col px-8 pt-2 pb-10">
          {problem && (
            <p role="alert" className="mb-5 text-destructive">
              {t[problem]}
            </p>
          )}
          <ImportPanel imports={imports} language={language} t={t} />
          <OcrPanel backend={backend} books={all} selectedId={selectedId} language={language} t={t} />
          {!collection && showsAll(query) && inProgress.length > 0 && (
            <ContinueReading backend={backend} books={inProgress} onOpen={onOpen} language={language} t={t} />
          )}
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="line-clamp-2 min-w-0 text-lg font-semibold tracking-tight break-words">{collection?.name ?? t[SHELVES[query.status]]}</h1>
            <p role="status" className="shrink-0 text-sm text-muted-foreground">
              {books && bookCount(found.length, language, t)}
            </p>
            {all.length > 0 && (
              <Toolbar query={query} inCollection={collection !== undefined} onQuery={onQuery} view={view} onView={onView} languages={languagesOf(all)} onExportNotes={onExportNotes} language={language} t={t} />
            )}
          </div>
          {typed && !search.inBooks && all.length > 0 && <SearchInside search={search} t={t} />}
          {!books && !problem && <p className="text-muted-foreground">{t.loadingBooks}</p>}
          {books?.length === 0 && (
            <Message title={t.emptyTitle} text={t.emptyText}>
              <div className="text-muted-foreground [&_svg]:size-12 [&_svg]:stroke-1">
                <LibraryIcon />
              </div>
              <p className="order-last text-sm text-muted-foreground">{t.dropHint}</p>
            </Message>
          )}
          {all.length > 0 && onShelf.length === 0 && <Message title={t.emptyCollectionTitle} text={t.emptyCollectionText} />}
          {onShelf.length > 0 && found.length === 0 && !search.inBooks && (
            <Message title={t.notFoundTitle} text={t.notFoundText}>
              <Button size="default" className="order-last" onClick={onClear}>
                <XIcon />
                {t.clearFilters}
              </Button>
            </Message>
          )}
          {found.length > 0 && (
            <BookShelf scroller={scroller} books={found} query={shownQuery} view={view} selectedId={selectedId} actions={actions} language={language} t={t} />
          )}
          {search.inBooks && <InsideBooks search={search} scroller={scroller} onOpen={onOpen} t={t} />}
        </div>
      </div>
    </main>
  );
}

function bookCount(count: number, language: UiLanguage, t: Messages): string {
  return `${count.toLocaleString(language)} ${count === 1 ? t.bookOne : t.bookMany}`;
}

function AddBooks({ onClick, t }: { onClick: () => void; t: Messages }) {
  return (
    <Button variant="default" className="ml-auto h-10 rounded-lg px-4" onClick={onClick}>
      <PlusIcon />
      {t.importBooks}
    </Button>
  );
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      {children}
      <h2 className="text-2xl font-medium tracking-tight">{title}</h2>
      <p className="text-muted-foreground">{text}</p>
    </div>
  );
}
