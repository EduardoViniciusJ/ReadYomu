// What the palette lists, for the screen below it and for what was typed.
import { BookOpenIcon, KeyboardIcon, type LucideIcon, MoonIcon, PaletteIcon, SearchIcon, SettingsIcon, SparklesIcon, StickyNoteIcon, TableOfContentsIcon } from "lucide-react";
import type { BookSummary, ShownTheme } from "../contracts";
import type { Messages } from "../i18n";
import { plain } from "../library/query";
import type { TocItem } from "../reader/types";
import type { Screen } from "./screen";

/** `books` and `chapters` list only those. */
export type Mode = "all" | "books" | "chapters";

export interface Item {
  id: string;
  label: string;
  /** The author of a book, or the page of a chapter. */
  hint?: string;
  icon: LucideIcon;
  /** A list the palette goes into, what to do after it closes, or what to wait for before it closes. */
  action: Mode | (() => void) | Waited;
}

/** May fail: the palette stays open to say why. */
export interface Waited {
  wait(): Promise<Outcome>;
}

export interface Outcome {
  /** What to do once the palette closed. Not `then`, which would make this a promise. */
  done(): void;
  /** Undoes the wait: the user closed the palette before it ended. */
  cancel(): void;
}

export interface Group {
  title: string;
  items: Item[];
}

export interface Sources {
  t: Messages;
  screen: Screen | null;
  books: BookSummary[];
  theme: ShownTheme;
  openBook(book: BookSummary): Promise<Outcome>;
  changeTheme(theme: ShownTheme): void;
  openSettings(): void;
  openShortcuts(): void;
}

const RECENT = 5;
const MOST_BOOKS = 50;

/** Every word typed is in the text; accents and case do not matter. */
function matches(typed: string): (text: string) => boolean {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  return (text) => {
    const found = plain(text);
    return words.every((word) => found.includes(word));
  };
}

export function groupsFor(mode: Mode, typed: string, sources: Sources): Group[] {
  const { t } = sources;
  const match = matches(typed);
  const listed = (title: string, items: Item[]) => (items.length > 0 ? [{ title, items }] : []);
  if (mode === "books") return listed(t.paletteBooks, bookItems(sources, match, MOST_BOOKS));
  if (mode === "chapters") return listed(t.paletteChapters, chapterItems(sources).filter((item) => match(item.label)));
  const commands = commandItems(sources).filter((item) => match(item.label));
  const query = typed.trim();
  // With nothing typed, only the books already opened.
  const books = query ? bookItems(sources, match, MOST_BOOKS) : bookItems({ ...sources, books: sources.books.filter(wasOpened) }, match, RECENT);
  const chapters = query ? chapterItems(sources).filter((item) => match(item.label)) : [];
  return [
    ...listed(t.paletteCommands, commands),
    ...listed(t.paletteBooks, books),
    ...listed(t.paletteChapters, chapters),
    // Last, so Enter on a command, a title or a chapter picks that one.
    ...listed(t.searchBook, query ? searchItem(sources, query) : []),
  ];
}

const wasOpened = (book: BookSummary) => book.lastOpenedAt !== null;

function commandItems(sources: Sources): Item[] {
  const { t, screen, theme } = sources;
  const items: Item[] = [{ id: "open-book", label: t.cmdOpenBook, icon: BookOpenIcon, action: "books" }];
  if (screen?.kind === "reader") {
    if (screen.toc.length > 0) items.push({ id: "chapter", label: t.cmdChapter, icon: TableOfContentsIcon, action: "chapters" });
    items.push(
      { id: "search", label: t.cmdSearchBook, icon: SearchIcon, action: () => screen.search("") },
      { id: "notes", label: t.cmdOpenNotes, icon: StickyNoteIcon, action: () => screen.openTab("notes") },
      { id: "chat", label: t.cmdOpenChat, icon: SparklesIcon, action: () => screen.openTab("ai") },
    );
  }
  items.push(
    theme === "light"
      ? { id: "theme", label: t.cmdDarkTheme, icon: MoonIcon, action: () => sources.changeTheme("dark") }
      : { id: "theme", label: t.cmdLightTheme, icon: MoonIcon, action: () => sources.changeTheme("light") },
  );
  if (theme !== "readyomu") items.push({ id: "brand-theme", label: t.cmdBrandTheme, icon: PaletteIcon, action: () => sources.changeTheme("readyomu") });
  items.push(
    { id: "settings", label: t.settings, icon: SettingsIcon, action: sources.openSettings },
    { id: "shortcuts", label: t.shortcutsTitle, icon: KeyboardIcon, action: sources.openShortcuts },
  );
  return items;
}

function searchItem({ t, screen }: Sources, query: string): Item[] {
  if (screen?.kind !== "reader") return [];
  return [{ id: "search-for", label: `${t.cmdSearchBook}: “${query}”`, icon: SearchIcon, action: () => screen.search(query) }];
}

/** The ones opened last come first. */
function bookItems({ books, openBook }: Sources, match: (text: string) => boolean, most: number): Item[] {
  return books
    .filter((book) => match(book.title))
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || a.title.localeCompare(b.title))
    .slice(0, most)
    .map((book) => ({ id: `book-${book.id}`, label: book.title, hint: book.author ?? undefined, icon: BookOpenIcon, action: { wait: () => openBook(book) } }));
}

function chapterItems({ screen, t }: Sources): Item[] {
  if (screen?.kind !== "reader") return [];
  const flat = (items: TocItem[]): TocItem[] => items.flatMap((item) => [item, ...flat(item.subitems ?? [])]);
  return flat(screen.toc).map((chapter, index) => ({
    id: `chapter-${index}`,
    label: chapter.label.trim() || "…",
    hint: chapter.page ? `${t.page} ${chapter.page}` : undefined,
    icon: TableOfContentsIcon,
    action: () => screen.goTo(chapter.href),
  }));
}
