import { type ReactNode, useCallback, useDeferredValue, useMemo, useState } from "react";
import type { Backend, BookSummary, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { Statistics } from "../stats/Statistics";
import { BookDetail } from "./BookDetail";
import { BookShelf, type View } from "./BookShelf";
import { ImportPanel } from "./ImportPanel";
import { DEFAULT_QUERY, languagesOf, type Query, selectBooks } from "./query";
import { RemoveDialog } from "./RemoveDialog";
import { Sidebar } from "./Sidebar";
import { SHELVES } from "./shelves";
import { Toolbar } from "./Toolbar";
import { useBooks } from "./useBooks";
import { useDrops } from "./useDrops";
import type { Imports } from "./useImports";

interface LibraryProps {
  backend: Backend;
  imports: Imports;
  language: UiLanguage;
  t: Messages;
  /** Error from outside the library. */
  error: MessageKey | null;
  /** Daily goal in minutes; `null` is off. */
  goal: number | null;
  onGoal: (minutes: number | null) => void;
  /** Language and theme. */
  settings: ReactNode;
  /** The book is already marked as opened; show it in the reader. */
  onRead: (book: BookSummary) => void;
}

export function Library({ backend, imports, language, t, error, goal, onGoal, settings, onRead }: LibraryProps) {
  const { books, error: booksError, reload } = useBooks(backend, imports.version);
  const [query, setQuery] = useState<Query>(DEFAULT_QUERY);
  const [view, setView] = useState<View>({ layout: "grid", coverSize: "medium" });
  const [inStatistics, setInStatistics] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<BookSummary | null>(null);
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const { start } = imports;
  const importDropped = useCallback(
    (paths: string[]) => {
      // The progress of the import is with the books.
      setInStatistics(false);
      start(paths);
    },
    [start],
  );
  const dropping = useDrops(backend, importDropped);

  // Typing stays smooth while a long list catches up.
  const shownQuery = useDeferredValue(query);
  const all = useMemo(() => books ?? [], [books]);
  const found = useMemo(() => selectBooks(all, shownQuery, language), [all, shownQuery, language]);
  const changeQuery = (change: Partial<Query>) => setQuery((current) => ({ ...current, ...change }));
  /** The sidebar chooses a shelf or searches: both show the books. */
  const showBooks = (change: Partial<Query>) => {
    setInStatistics(false);
    changeQuery(change);
  };
  const changeView = (change: Partial<View>) => setView((current) => ({ ...current, ...change }));
  const selected = all.find(({ id }) => id === selectedId);
  const problem = error ?? booksError ?? imports.error ?? actionError;

  /** Runs an action and shows why it failed. */
  const attempt = async (action: () => Promise<void>) => {
    setActionError(null);
    try {
      await action();
    } catch (reason) {
      setActionError(errorKey(reason));
    }
  };
  const open = (book: BookSummary) => void attempt(async () => onRead(await backend.openBook(book.id)));
  const choose = () => void attempt(async () => imports.start(await backend.chooseFiles(t.bookFiles)));
  const actions = { onOpen: open, onRemove: setRemoving, onSelect: ({ id }: BookSummary) => setSelectedId(id) };

  const menu = (
    <button
      type="button"
      className="btn btn-sm md:hidden"
      aria-expanded={menuOpen}
      aria-controls="sidebar"
      onClick={() => setMenuOpen(!menuOpen)}
    >
      {t.menu}
    </button>
  );

  return (
    <div className="flex h-screen flex-col bg-base-100 text-base-content md:flex-row">
      <Sidebar
        books={all}
        query={query}
        onQuery={showBooks}
        inStatistics={inStatistics}
        onStatistics={() => setInStatistics(true)}
        open={menuOpen}
        onOpen={open}
        language={language}
        t={t}
      >
        {settings}
      </Sidebar>
      {inStatistics ? (
        <Statistics backend={backend} goal={goal} onGoal={onGoal} error={problem} language={language} t={t} menu={menu} />
      ) : (
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex flex-col gap-4 border-b border-base-300 px-6 py-4">
            <div className="flex items-center gap-3">
              {menu}
              <h1 className="text-2xl font-semibold tracking-tight">{t[SHELVES[query.status]]}</h1>
              <p role="status" className="text-sm text-muted">
                {books && bookCount(found.length, language, t)}
              </p>
              <div className="ml-auto">
                <ImportButton onClick={choose} t={t} />
              </div>
            </div>
            {all.length > 0 && (
              <Toolbar
                query={query}
                onQuery={changeQuery}
                view={view}
                onView={changeView}
                languages={languagesOf(all)}
                language={language}
                t={t}
              />
            )}
          </header>
          {problem && (
            <p role="alert" className="px-6 pt-4 text-error">
              {t[problem]}
            </p>
          )}
          <ImportPanel imports={imports} language={language} t={t} />
          {!books && !booksError && <p className="p-6 text-muted">{t.loadingBooks}</p>}
          {books?.length === 0 && (
            <Message title={t.emptyTitle} text={t.emptyText}>
              <div aria-hidden="true" className="empty-shelf" />
              <div className="order-last flex flex-col items-center gap-3">
                <ImportButton onClick={choose} t={t} />
                <p className="text-sm text-muted">{t.dropHint}</p>
              </div>
            </Message>
          )}
          {all.length > 0 && found.length === 0 && (
            <Message title={t.notFoundTitle} text={t.notFoundText}>
              <button type="button" className="btn btn-primary order-last" onClick={() => setQuery({ ...DEFAULT_QUERY, sort: query.sort })}>
                {t.clearFilters}
              </button>
            </Message>
          )}
          {found.length > 0 && (
            <BookShelf
              books={found}
              query={shownQuery}
              view={view}
              selectedId={selectedId}
              actions={actions}
              language={language}
              t={t}
            />
          )}
        </main>
      )}
      {selected && !inStatistics && (
        <BookDetail
          backend={backend}
          book={selected}
          language={language}
          t={t}
          onOpen={open}
          onRemove={setRemoving}
          onClose={() => setSelectedId(null)}
        />
      )}
      {removing && (
        <RemoveDialog
          book={removing}
          t={t}
          remove={backend.removeBook}
          onRemoved={() => {
            setRemoving(null);
            reload();
          }}
          onClose={() => setRemoving(null)}
        />
      )}
      {dropping && <DropOverlay t={t} />}
    </div>
  );
}

function bookCount(count: number, language: UiLanguage, t: Messages): string {
  return `${count.toLocaleString(language)} ${count === 1 ? t.bookOne : t.bookMany}`;
}

function ImportButton({ onClick, t }: { onClick: () => void; t: Messages }) {
  return (
    <button type="button" className="btn btn-primary btn-sm" onClick={onClick}>
      {t.importBooks}
    </button>
  );
}

/** Covers the window while files are over it. The drop itself comes from the system, with the paths. */
function DropOverlay({ t }: { t: Messages }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-content-center border-4 border-dashed border-accent bg-base-100/90 text-center">
      <p className="text-2xl font-semibold">{t.dropTitle}</p>
      <p className="mt-2 text-muted">{t.dropText}</p>
    </div>
  );
}

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      {children}
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-muted">{text}</p>
    </div>
  );
}
