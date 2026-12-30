import { MenuIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { CanvasList } from "../canvas/CanvasList";
import { CanvasScreen } from "../canvas/CanvasScreen";
import { useScreenCommands } from "../commands/screen";
import { Button } from "../components/ui/button";
import type { Backend, BookSummary, Collection, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { LIBRARY_KEYS, pressed } from "../keys";
import type { BookPlace, StartAt } from "../reader/types";
import { Statistics } from "../stats/Statistics";
import { BookDetail } from "./BookDetail";
import type { BookActions } from "./BookMenu";
import type { View } from "./BookShelf";
import { CollectionDialog } from "./CollectionDialog";
import { CollectionList } from "./CollectionList";
import { ConfirmDialog } from "./ConfirmDialog";
import { ExportDialog } from "./ExportDialog";
import { DEFAULT_QUERY, type Query } from "./query";
import { RemoveDialog } from "./RemoveDialog";
import type { LibrarySearch as Search } from "./search/useLibrarySearch";
import { ShelfPage } from "./ShelfPage";
import { type Page, Sidebar } from "./Sidebar";
import { useDrops } from "./useDrops";
import type { Imports } from "./useImports";
import { useList } from "./useList";
import { placeOfWord } from "../vocabulary/placeOfWord";
import type { VocabWord } from "../vocabulary/contracts";
import { VocabularyPage } from "../vocabulary/VocabularyPage";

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
  /** The Settings screen; `menu` opens the sidebar in a narrow window. */
  settingsPage: (menu: ReactNode, onExportNotes: () => void) => ReactNode;
  /** The text of the search and what it found inside the books. */
  search: Search;
  /** The book is already marked as opened; show it in the reader: at a search result, at a place or where the user stopped. */
  onRead: (book: BookSummary, at: StartAt | null, place?: Omit<BookPlace, "quote">) => void;
  /** The command palette asked for the Settings screen from the reader. */
  startInSettings?: boolean;
}

/** What the dialog that asks a name is for. A new collection may start with a book. */
type Naming = { type: "new"; book: BookSummary | null } | { type: "rename"; collection: Collection };

export function Library({ backend, imports, language, t, error, goal, onGoal, settingsPage, search, onRead, startInSettings = false }: LibraryProps) {
  const { items: books, error: booksError, reload: reloadBooks } = useList(backend.listBooks, imports.version);
  const collectionList = useList(backend.listCollections, imports.version);
  const [filters, setFilters] = useState<Query>(DEFAULT_QUERY);
  const query = { ...filters, text: search.query };
  const [view, setView] = useState<View>({ layout: "grid", coverSize: "medium" });
  /** One page at a time beside the sidebar. */
  const [page, setPage] = useState<Page>(startInSettings ? "settings" : "books");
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
  const { start } = imports;
  const importDropped = useCallback(
    (paths: string[]) => {
      // The progress of the import is with the books.
      setPage("books");
      start(paths);
    },
    [start],
  );
  const dropping = useDrops(backend, importDropped);
  const field = useRef<HTMLInputElement>(null);
  /** Counts the times the shortcut asked for the field, which may still have to come to the screen. */
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (asked === 0) return;
    field.current?.focus();
    field.current?.select();
  }, [asked]);
  const onBoard = board !== null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const settings = pressed(LIBRARY_KEYS.settings, event);
      // Over a board only with Shift, as it always was: Ctrl+F alone would drop the board by accident.
      const search = !event.altKey && pressed(LIBRARY_KEYS.search, event) && (!onBoard || event.shiftKey);
      if (!settings && !search) return;
      event.preventDefault();
      setBoard(null);
      setPage(settings ? "settings" : "books");
      if (search) setAsked((times) => times + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBoard]);

  useScreenCommands({
    kind: "library",
    openSettings: () => {
      setBoard(null);
      setPage("settings");
    },
  });

  const all = books ?? [];
  const collections = collectionList.items ?? [];
  const collection = collections.find(({ id }) => id === collectionId);
  const changeQuery = ({ text, ...change }: Partial<Query>) => {
    if (text !== undefined) search.setQuery(text);
    setFilters((current) => ({ ...current, ...change }));
  };
  /** In a narrow window the menu closes once the place is chosen. */
  const choosePage = (next: Page) => {
    setPage(next);
    setMenuOpen(false);
  };
  /** A shelf leaves the collection, and a collection has the books of every shelf. */
  const showBooks = (status: Query["status"], collection: string | null = null) => {
    choosePage("books");
    setCollectionId(collection);
    changeQuery({ status });
  };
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
  const opening = useRef(false);
  const open = (book: BookSummary, at: StartAt | null = null, place?: Omit<BookPlace, "quote">) => {
    // One click is enough: the second of a double one is for nothing.
    if (opening.current) return;
    opening.current = true;
    void attempt(async () => onRead(await backend.openBook(book.id), at, place)).finally(() => {
      opening.current = false;
    });
  };
  const goToWord = (word: VocabWord) => {
    const book = all.find(({ id }) => id === word.bookId);
    if (book) open(book, null, placeOfWord(word));
  };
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
    <Button
      className="md:hidden"
      aria-expanded={menuOpen}
      aria-controls="sidebar"
      onClick={() => setMenuOpen(!menuOpen)}
    >
      <MenuIcon />
      {t.menu}
    </Button>
  );

  return (
    <div className="flex h-screen flex-col bg-background text-foreground md:flex-row">
      <Sidebar
        books={all}
        shelf={page === "books" && !collection ? query.status : null}
        onShelf={(shelf) => showBooks(shelf)}
        page={page}
        onPage={choosePage}
        collections={
          <CollectionList
            collections={collections}
            shownId={page === "books" ? collectionId : null}
            actions={{
              onShow: ({ id }) => showBooks("all", id),
              onCreate: () => setNaming({ type: "new", book: null }),
              onRename: (chosen) => setNaming({ type: "rename", collection: chosen }),
              onDelete: setDeleting,
            }}
            language={language}
            t={t}
          />
        }
        open={menuOpen}
        language={language}
        t={t}
      />
      {page === "settings" && settingsPage(menu, () => setExporting(true))}
      {page === "statistics" && <Statistics backend={backend} goal={goal} onGoal={onGoal} error={problem} language={language} t={t} menu={menu} />}
      {page === "vocabulary" && <VocabularyPage backend={backend} onGo={goToWord} error={problem} language={language} t={t} menu={menu} />}
      {page === "canvases" && <CanvasList backend={backend} books={all} error={problem} onOpen={setBoard} language={language} t={t} menu={menu} />}
      {page === "books" && (
        <ShelfPage
          backend={backend}
          books={books}
          collection={collection}
          query={query}
          onQuery={changeQuery}
          onClear={() => changeQuery({ ...DEFAULT_QUERY, sort: query.sort })}
          view={view}
          onView={(change) => setView((current) => ({ ...current, ...change }))}
          search={search}
          field={field}
          imports={imports}
          onImport={choose}
          onExportNotes={() => setExporting(true)}
          onOpen={open}
          actions={actions}
          selectedId={selectedId}
          problem={problem}
          language={language}
          t={t}
          menu={menu}
        />
      )}
      {selected && page === "books" && (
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

/** Covers the window while files are over it. The drop itself comes from the system, with the paths. */
function DropOverlay({ t }: { t: Messages }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-content-center m-4 animate-born rounded-lg border-2 border-dashed border-primary bg-accent/95 text-center">
      <p className="text-2xl font-semibold tracking-tight">{t.dropTitle}</p>
      <p className="mt-2 text-muted-foreground">{t.dropText}</p>
    </div>
  );
}
