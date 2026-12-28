import { type ReactNode, useCallback } from "react";
import type { BookSummary, CanvasStore, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { BookCover } from "../library/BookCover";
import { useList } from "../library/useList";
import { closedBoards } from "./saver";

interface CanvasListProps {
  backend: CanvasStore;
  books: BookSummary[];
  /** Error from the library. */
  error: MessageKey | null;
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu: ReactNode;
}

/** The books with something on their board, the last changed first. */
export function CanvasList({ backend, books, error, onOpen, language, t, menu }: CanvasListProps) {
  const load = useCallback(() => closedBoards.tried().then(() => backend.listCanvases()), [backend]);
  const { items, error: listError } = useList(load, 0);
  const problem = error ?? listError;
  const shown = (items ?? []).flatMap(({ bookId, cards }) => {
    const book = books.find(({ id }) => id === bookId);
    return book ? [{ book, cards }] : [];
  });
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <header className="flex items-center gap-3 px-8 pt-6 pb-4">
        {menu}
        <h1 className="text-2xl font-semibold tracking-tight">{t.canvas}</h1>
      </header>
      {problem && (
        <p role="alert" className="px-8 pb-4 text-destructive">
          {t[problem]}
        </p>
      )}
      {items && shown.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <h2 className="text-2xl font-medium tracking-tight">{t.canvasListEmptyTitle}</h2>
          <p className="text-muted-foreground">{t.canvasListEmptyText}</p>
        </div>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3 px-8 pb-6">
        {shown.map(({ book, cards }) => (
          <li key={book.id}>
            <button type="button" className="slip flex w-full cursor-pointer items-center gap-3 p-3 text-left" onClick={() => onOpen(book)}>
              <span className="w-10 shrink-0">
                <BookCover book={book} blank />
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{book.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {cards.toLocaleString(language)} {cards === 1 ? t.cardOne : t.cardMany}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
