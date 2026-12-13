import { type ReactNode, useDeferredValue, useMemo, useState } from "react";
import type { Backend, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { BookShelf, type View } from "./BookShelf";
import { DEFAULT_QUERY, languagesOf, type Query, selectBooks } from "./query";
import { Sidebar } from "./Sidebar";
import { SHELVES } from "./shelves";
import { Toolbar } from "./Toolbar";
import { useBooks } from "./useBooks";

interface LibraryProps {
  backend: Backend;
  language: UiLanguage;
  t: Messages;
  /** Error from outside the library. */
  error: MessageKey | null;
  /** Language and theme. */
  settings: ReactNode;
}

export function Library({ backend, language, t, error, settings }: LibraryProps) {
  const { books, error: booksError } = useBooks(backend);
  const [query, setQuery] = useState<Query>(DEFAULT_QUERY);
  const [view, setView] = useState<View>({ layout: "grid", coverSize: "medium" });
  const [menuOpen, setMenuOpen] = useState(false);

  // Typing stays smooth while a long list catches up.
  const shownQuery = useDeferredValue(query);
  const all = useMemo(() => books ?? [], [books]);
  const found = useMemo(() => selectBooks(all, shownQuery, language), [all, shownQuery, language]);
  const changeQuery = (change: Partial<Query>) => setQuery((current) => ({ ...current, ...change }));
  const changeView = (change: Partial<View>) => setView((current) => ({ ...current, ...change }));
  const problem = error ?? booksError;

  return (
    <div className="flex h-screen flex-col bg-base-100 text-base-content md:flex-row">
      <Sidebar books={all} query={query} onQuery={changeQuery} open={menuOpen} language={language} t={t}>
        {settings}
      </Sidebar>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-col gap-4 border-b border-base-300 px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn btn-sm md:hidden"
              aria-expanded={menuOpen}
              aria-controls="sidebar"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {t.menu}
            </button>
            <h1 className="text-2xl font-semibold tracking-tight">{t[SHELVES[query.status]]}</h1>
            <p role="status" className="text-sm text-muted">
              {books && bookCount(found.length, language, t)}
            </p>
            <div className="ml-auto">
              <ImportButton t={t} />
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
        {!books && !booksError && <p className="p-6 text-muted">{t.loadingBooks}</p>}
        {books?.length === 0 && (
          <Message title={t.emptyTitle} text={t.emptyText}>
            <div aria-hidden="true" className="empty-shelf" />
            <div className="order-last">
              <ImportButton t={t} />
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
        {found.length > 0 && <BookShelf books={found} query={shownQuery} view={view} language={language} t={t} />}
      </main>
    </div>
  );
}

function bookCount(count: number, language: UiLanguage, t: Messages): string {
  return `${count.toLocaleString(language)} ${count === 1 ? t.bookOne : t.bookMany}`;
}

/** Disabled until T15. */
function ImportButton({ t }: { t: Messages }) {
  return (
    <button type="button" disabled title={t.comingSoon} className="btn btn-primary btn-sm">
      {t.importBooks}
    </button>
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
