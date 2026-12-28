import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Backend, BookSummary, ShownTheme, UiLanguage, UiTheme } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { GENERAL_KEYS, pressed } from "../keys";
import { CommandPalette } from "./CommandPalette";
import { type Screen, ScreenContext } from "./screen";
import { ShortcutsDialog } from "./ShortcutsDialog";

interface CommandsProps {
  backend: Backend;
  t: Messages;
  language: UiLanguage;
  /** The one on the screen. */
  theme: ShownTheme;
  onTheme: (theme: UiTheme) => void;
  /** The id of the book in the reader. */
  reading: string | null;
  /** The book is already marked as opened; show it in the reader. */
  onRead: (book: BookSummary) => void;
  /** Settings asked from a screen that does not have them. */
  onSettings: () => void;
  children: ReactNode;
}

/** Another dialog, popover or menu may hold text being typed: it is not covered. */
const BUSY = "dialog[open], [role=dialog], [role=alertdialog], [role=menu]";

/** The command palette (Ctrl+K) and the list of shortcuts (Ctrl+/), over the screen. */
export function Commands({ children, ...props }: CommandsProps) {
  const screen = useRef<Screen | null>(null);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  // Here, not in the palette: read after the palette is gone.
  const onScreen = useRef(props.reading);
  onScreen.current = props.reading;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      const open = pressed(GENERAL_KEYS.palette, event) ? setPalette : pressed(GENERAL_KEYS.shortcuts, event) ? setShortcuts : null;
      if (!open) return;
      // Never the web view's own action.
      event.preventDefault();
      if (!event.repeat && !document.querySelector(BUSY)) open(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <ScreenContext value={screen}>
      {children}
      {palette && (
        <Palette {...props} onScreen={onScreen} screen={screen.current} onShortcuts={() => setShortcuts(true)} onClose={() => setPalette(false)} />
      )}
      {shortcuts && <ShortcutsDialog t={props.t} onClose={() => setShortcuts(false)} />}
    </ScreenContext>
  );
}

interface PaletteProps extends Omit<CommandsProps, "children"> {
  /** The book in the reader at any moment. */
  onScreen: RefObject<string | null>;
  screen: Screen | null;
  onShortcuts: () => void;
  onClose: () => void;
}

/** Reads the books when it opens, and opens the chosen one. */
function Palette({ backend, t, theme, onTheme, reading, onScreen, onRead, onSettings, screen, onShortcuts, onClose }: PaletteProps) {
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  // What the screen could do when the palette opened.
  const [shown] = useState(screen);

  useEffect(() => {
    let gone = false;
    backend.listBooks().then(
      (found) => !gone && setBooks(found),
      (reason: unknown) => !gone && setError(errorKey(reason)),
    );
    return () => {
      gone = true;
    };
  }, [backend]);

  const openBook = async (book: BookSummary) => {
    if (book.id === reading) return { done: () => {}, cancel: () => {} };
    const opened = await backend.openBook(book.id);
    return {
      done: () => onRead(opened),
      // Rust now shows the AI tools this book: give them back what is on screen. Best effort.
      cancel: () => {
        const shownNow = onScreen.current;
        void (shownNow ? backend.openBook(shownNow) : backend.closeBook(book.id)).catch(() => {});
      },
    };
  };

  return (
    <CommandPalette
      error={error}
      onClose={onClose}
      sources={{
        t,
        screen: shown,
        books,
        theme,
        openBook,
        toggleTheme: () => onTheme(theme === "light" ? "dark" : "light"),
        openSettings: () => (shown?.kind === "library" ? shown.openSettings() : onSettings()),
        openShortcuts: onShortcuts,
      }}
    />
  );
}
