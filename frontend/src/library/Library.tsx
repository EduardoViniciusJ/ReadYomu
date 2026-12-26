import { DownloadIcon, LibraryIcon, MenuIcon, UploadIcon, XIcon } from "lucide-react";
import { type ReactNode, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { CanvasList } from "../canvas/CanvasList";
import { CanvasScreen } from "../canvas/CanvasScreen";
import { useScreenCommands } from "../commands/screen";
import type { Backend, BookSummary, Collection, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { LIBRARY_KEYS, pressed } from "../keys";
import type { BookPlace, StartAt } from "../reader/types";
import { Statistics } from "../stats/Statistics";
import { BookDetail } from "./BookDetail";
import type { BookActions } from "./BookMenu";
import { BookShelf, type View } from "./BookShelf";
import { CollectionDialog } from "./CollectionDialog";
import { CollectionList } from "./CollectionList";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContinueReading } from "./ContinueReading";
import { ExportDialog } from "./ExportDialog";
import { ImportPanel } from "./ImportPanel";
import { bookToContinue, DEFAULT_QUERY, languagesOf, type Query, selectBooks, showsAll } from "./query";
import { RemoveDialog } from "./RemoveDialog";
import { isSearchShortcut, LibrarySearch } from "./search/LibrarySearch";
import type { LibrarySearch as Search } from "./search/useLibrarySearch";
import { Sidebar } from "./Sidebar";
import { SHELVES } from "./shelves";
import { Toolbar } from "./Toolbar";
import { useDrops } from "./useDrops";
import type { Imports } from "./useImports";
import { useList } from "./useList";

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
  /** Language and theme, in the sidebar. */
  settings: ReactNode;
  /** The Settings screen; `menu` opens the sidebar in a narrow window. */
  settingsPage: (menu: ReactNode, onExportNotes: () => void) => ReactNode;
  /** The search in every book. */
  search: Search;
  /** The book is already marked as opened; show it in the reader: at a search result, at a place or where the user stopped. */
  onRead: (book: BookSummary, at: StartAt | null, place?: Omit<BookPlace, "quote">) => void;
  /** The command palette asked for the Settings screen from the reader. */
  startInSettings?: boolean;
}

/** What the dialog that asks a name is for. A new collection may start with a book. */
type Naming = { type: "new"; book: BookSummary | null } | { type: "rename"; collection: Collection };

export function Library({ backend, imports, language, t, error, goal, onGoal, settings, settingsPage, search, onRead, startInSettings = false }: LibraryProps) {
  const { items: books, error: booksError, reload: reloadBooks } = useList(backend.listBooks, imports.version);
  const collectionList = useList(backend.listCollections, imports.version);
  const [query, setQuery] = useState<Query>(DEFAULT_QUERY);
  const [view, setView] = useState<View>({ layout: "grid", coverSize: "medium" });
  const [inStatistics, setInStatistics] = useState(false);
  const [inSettings, setInSettings] = useState(startInSettings);
  const { open: inSearch, setOpen: setInSearch } = search;
  const [inCanvases, setInCanvases] = useState(false);
  /** The book whose board is on the screen, in the place of the library. */
  const [board, setBoard] = useState<BookSummary | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<BookSummary | null>(null);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [deleting, setDeleting] = useState<Collection | null>(null);
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const [exporting, setExporting] = useState(false);
  /** One page at a time beside the sidebar. */
  const goTo = useCallback(
    (page: "books" | "search" | "statistics" | "canvases" | "settings") => {
      setInSearch(page === "search");
      setInStatistics(page === "statistics");
      setInCanvases(page === "canvases");
      setInSettings(page === "settings");
    },
    [setInSearch],
  );
  const { start } = imports;
  const importDropped = useCallback(
    (paths: string[]) => {
      // The progress of the import is with the books.
      goTo("books");
      start(paths);
    },
    [start, goTo],
  );
  const dropping = useDrops(backend, importDropped);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (pressed(LIBRARY_KEYS.settings, event)) {
        event.preventDefault();
        setBoard(null);
        goTo("settings");
      } else if (isSearchShortcut(event)) {
        event.preventDefault();
        setBoard(null);
        goTo("search");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo]);

  useScreenCommands({
    kind: "library",
    openSettings: () => {
      setBoard(null);
      goTo("settings");
    },
  });

  // Typing stays smooth while a long list catches up.
  const shownQuery = useDeferredValue(query);
  const all = useMemo(() => books ?? [], [books]);
  const collections = collectionList.items ?? [];
  const collection = collections.find(({ id }) => id === collectionId);
  const onShelf = useMemo(() => {
    const ids = collection && new Set(collection.bookIds);
    return ids ? all.filter(({ id }) => ids.has(id)) : all;
  }, [all, collection]);
  const found = useMemo(() => selectBooks(onShelf, shownQuery, language), [onShelf, shownQuery, language]);
  const changeQuery = (change: Partial<Query>) => setQuery((current) => ({ ...current, ...change }));
  /** The sidebar chooses a shelf or searches: both show the books. A shelf leaves the collection. */
  const showBooks = (change: Partial<Query>) => {
    goTo("books");
    if (change.status) setCollectionId(null);
    changeQuery(change);
  };
  const changeView = (change: Partial<View>) => setView((current) => ({ ...current, ...change }));
  const inProgress = useMemo(() => bookToContinue(all), [all]);
  const selected = all.find(({ id }) => id === selectedId);
  const problem = error ?? booksError ?? collectionList.error ?? imports.error ?? actionError;

  /** Runs an action and shows why it failed. */
  const attempt = async (action: () => Promise<void>) => {
    setActionError(null);
    try {
      await action();
    } catch (reason) {
      setActionError(errorKey(reason));
    }
  };
  const open = (book: BookSummary, at: StartAt | null = null, place?: Omit<BookPlace, "quote">) =>
    void attempt(async () => onRead(await backend.openBook(book.id), at, place));
  const exportNotes = (book: BookSummary) => void attempt(async () => void (await backend.exportNotesMarkdown(book.id)));
  const choose = () => void attempt(async () => imports.start(await backend.chooseFiles(t.bookFiles)));
  const collect = (book: BookSummary, { id }: Collection, included: boolean) =>
    void attempt(async () => {
      await backend.setBookInCollection(id, book.id, included);
      collectionList.reload();
    });
  const saveName = async (name: string) => {
    if (naming?.type === "rename") {
      await backend.renameCollection(naming.collection.id, name);
    } else {
      const created = await backend.createCollection(name);
      if (naming?.book) collect(naming.book, created, true);
    }
    collectionList.reload();
  };
  const actions: BookActions = {
    onOpen: (book) => open(book),
    onCanvas: setBoard,
    onRemove: setRemoving,
    onExportNotes: exportNotes,
    onSelect: ({ id }) => setSelectedId(id),
    collections,
    onCollect: collect,
    onNewCollection: (book) => setNaming({ type: "new", book }),
  };

  if (board) {
    const openAt = (book: BookSummary, place: Omit<BookPlace, "quote">) => {
      setBoard(null);
      open(book, null, place);
    };
    return <CanvasScreen backend={backend} book={board} onGoTo={openAt} onClose={() => setBoard(null)} t={t} />;
  }

  const menu = (
    <button
      type="button"
      className="btn btn-sm md:hidden"
      aria-expanded={menuOpen}
      aria-controls="sidebar"
      onClick={() => setMenuOpen(!menuOpen)}
    >
      <MenuIcon />
      {t.menu}
    </button>
  );

  return (
    <div className="flex h-screen flex-col bg-background text-foreground md:flex-row">
      <Sidebar
        books={all}
        query={query}
        onQuery={showBooks}
        inCollection={collection !== undefined}
        collections={
          <CollectionList
            collections={collections}
            shownId={inStatistics || inSettings || inSearch || inCanvases ? null : collectionId}
            actions={{
              onShow: ({ id }) => {
                showBooks({ status: "all" });
                setCollectionId(id);
              },
              onCreate: () => setNaming({ type: "new", book: null }),
              onRename: (chosen) => setNaming({ type: "rename", collection: chosen }),
              onDelete: setDeleting,
            }}
            language={language}
            t={t}
          />
        }
        inSearch={inSearch}
        onSearch={() => {
          goTo("search");
        }}
        inStatistics={inStatistics}
        onStatistics={() => {
          goTo("statistics");
        }}
        inCanvases={inCanvases}
        onCanvases={() => {
          goTo("canvases");
        }}
        inSettings={inSettings}
        onSettings={() => {
          goTo("settings");
        }}
        open={menuOpen}
        language={language}
        t={t}
      >
        {settings}
      </Sidebar>
      {inSettings ? (
        settingsPage(menu, () => setExporting(true))
      ) : inStatistics ? (
        <Statistics backend={backend} goal={goal} onGoal={onGoal} error={problem} language={language} t={t} menu={menu} />
      ) : inSearch ? (
        <LibrarySearch search={search} onOpen={open} error={problem} t={t} menu={menu} />
      ) : inCanvases ? (
        <CanvasList backend={backend} books={all} error={problem} onOpen={setBoard} language={language} t={t} menu={menu} />
      ) : (
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex flex-col gap-5 px-6 pt-6 pb-4">
            <div className="flex items-center gap-3">
              {menu}
              <h1 className="line-clamp-2 min-w-0 text-2xl font-semibold tracking-tight break-words">
                {collection?.name ?? t[SHELVES[query.status]]}
              </h1>
              <p role="status" className="shrink-0 text-sm text-muted-foreground">
                {books && bookCount(found.length, language, t)}
              </p>
              <div className="ml-auto flex gap-2">
                {all.length > 0 && (
                  <button type="button" className="btn btn-sm" onClick={() => setExporting(true)}>
                    <UploadIcon />
                    {t.exportNotes}…
                  </button>
                )}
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
            <p role="alert" className="px-6 pt-4 text-destructive">
              {t[problem]}
            </p>
          )}
          {!collection && showsAll(query) && inProgress && <ContinueReading book={inProgress} onOpen={(book) => open(book)} language={language} t={t} />}
          <ImportPanel imports={imports} language={language} t={t} />
          {!books && !booksError && <p className="p-6 text-muted-foreground">{t.loadingBooks}</p>}
          {books?.length === 0 && (
            <Message title={t.emptyTitle} text={t.emptyText}>
              <div className="text-muted-foreground [&_svg]:size-12 [&_svg]:stroke-1">
                <LibraryIcon />
              </div>
              <div className="order-last flex flex-col items-center gap-3">
                <ImportButton onClick={choose} t={t} />
                <p className="text-sm text-muted-foreground">{t.dropHint}</p>
              </div>
            </Message>
          )}
          {all.length > 0 && onShelf.length === 0 && <Message title={t.emptyCollectionTitle} text={t.emptyCollectionText} />}
          {onShelf.length > 0 && found.length === 0 && (
            <Message title={t.notFoundTitle} text={t.notFoundText}>
              <button type="button" className="btn btn-neutral order-last" onClick={() => setQuery({ ...DEFAULT_QUERY, sort: query.sort })}>
                <XIcon />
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
      {selected && !inStatistics && !inSettings && !inSearch && !inCanvases && (
        <BookDetail
          backend={backend}
          book={selected}
          language={language}
          t={t}
          onOpen={(book) => open(book)}
          onCanvas={setBoard}
          onRemove={setRemoving}
          onExportNotes={exportNotes}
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
            search.forget(removing.id);
            reloadBooks();
            collectionList.reload();
          }}
          onClose={() => setRemoving(null)}
        />
      )}
      {naming && (
        <CollectionDialog
          title={naming.type === "new" ? t.newCollection : t.renameCollection}
          action={naming.type === "new" ? t.create : t.save}
          name={naming.type === "new" ? "" : naming.collection.name}
          t={t}
          save={saveName}
          onClose={() => setNaming(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t.deleteCollectionTitle}
          name={deleting.name}
          text={t.deleteCollectionText}
          action={t.deleteCollection}
          t={t}
          onConfirm={async () => {
            await backend.deleteCollection(deleting.id);
            setDeleting(null);
            collectionList.reload();
          }}
          onClose={() => setDeleting(null)}
        />
      )}
      {exporting && <ExportDialog books={all} t={t} exportTo={backend.exportNotesFolder} onClose={() => setExporting(false)} />}
      {dropping && <DropOverlay t={t} />}
    </div>
  );
}

function bookCount(count: number, language: UiLanguage, t: Messages): string {
  return `${count.toLocaleString(language)} ${count === 1 ? t.bookOne : t.bookMany}`;
}

function ImportButton({ onClick, t }: { onClick: () => void; t: Messages }) {
  return (
    <button type="button" className="btn btn-neutral btn-sm" onClick={onClick}>
      <DownloadIcon />
      {t.importBooks}
    </button>
  );
}

/** Covers the window while files are over it. The drop itself comes from the system, with the paths. */
function DropOverlay({ t }: { t: Messages }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-content-center m-4 animate-born rounded-lg border-2 border-dashed border-primary bg-accent/95 text-center">
      <p className="text-2xl font-semibold tracking-tight">{t.dropTitle}</p>
      <p className="mt-2 text-muted-foreground">{t.dropText}</p>
    </div>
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
