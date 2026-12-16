import type { ReactNode } from "react";
import { version } from "../../package.json";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { BookProgress } from "./BookMeta";
import { SearchIcon } from "./icons";
import { bookToContinue, countByStatus, type Query } from "./query";
import { SHELVES } from "./shelves";

interface SidebarProps {
  books: BookSummary[];
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  /** The statistics are on the screen, not a shelf. */
  inStatistics: boolean;
  onStatistics: () => void;
  /** Only matters in a narrow window; a wide one always shows the sidebar. */
  open: boolean;
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
  /** Language and theme. */
  children: ReactNode;
}

export function Sidebar({ books, query, onQuery, inStatistics, onStatistics, open, onOpen, language, t, children }: SidebarProps) {
  return (
    <aside
      id="sidebar"
      className={`${open ? "flex" : "hidden"} max-h-[70vh] shrink-0 flex-col border-base-300 bg-secondary text-secondary-content max-md:border-b md:flex md:max-h-none md:w-60 md:border-r`}
    >
      <div className="p-4">
        <p className="mb-4 flex items-baseline justify-between text-lg font-semibold tracking-tight">
          ReadYomu
          <span className="text-xs font-normal tracking-normal text-muted">
            {t.appVersion} {version}
          </span>
        </p>
        <label className="input input-sm w-full">
          <SearchIcon />
          <input
            type="search"
            className="placeholder:text-muted placeholder:opacity-100"
            aria-label={t.search}
            placeholder={t.search}
            value={query.text}
            onChange={(event) => onQuery({ text: event.target.value })}
          />
        </label>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-4 pt-1" aria-label={t.library}>
        <Shelves books={books} shown={inStatistics ? null : query.status} onQuery={onQuery} language={language} t={t} />
        <Section title={t.study}>
          <li>
            <button type="button" disabled title={t.comingSoon} className="min-h-9 w-full px-3 text-left text-sm opacity-40">
              {t.vocabulary}
            </button>
          </li>
          <li>
            <NavButton current={inStatistics} onClick={onStatistics}>
              {t.statistics}
            </NavButton>
          </li>
        </Section>
        <Section title={t.collections}>
          <li className="px-3 text-sm text-muted">{t.noCollections}</li>
        </Section>
      </nav>

      <div className="flex flex-col gap-3 border-t border-base-300 p-4">
        <ContinueReading book={bookToContinue(books)} onOpen={onOpen} language={language} t={t} />
        {children}
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h2 className="mb-1 px-3 text-[0.6875rem] font-medium tracking-widest text-muted uppercase">{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

function NavButton({ current, onClick, children }: { current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={`flex min-h-9 w-full cursor-pointer items-center justify-between rounded-field px-3 text-sm ${
        current ? "bg-primary text-primary-content" : "hover:bg-base-content/10"
      }`}
    >
      {children}
    </button>
  );
}

interface ShelvesProps extends Pick<SidebarProps, "books" | "onQuery" | "language" | "t"> {
  /** `null` when no shelf is on the screen. */
  shown: Query["status"] | null;
}

function Shelves({ books, shown, onQuery, language, t }: ShelvesProps) {
  const counts = countByStatus(books);
  const shelves = Object.entries(SHELVES) as [Query["status"], keyof Messages][];
  return (
    <Section title={t.library}>
      {shelves.map(([shelf, name]) => (
        <li key={shelf}>
          <NavButton current={shown === shelf} onClick={() => onQuery({ status: shelf })}>
            {t[name]}{" "}
            <span className="text-xs">{counts[shelf].toLocaleString(language)}</span>
          </NavButton>
        </li>
      ))}
    </Section>
  );
}

interface ContinueReadingProps {
  book: BookSummary | undefined;
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
}

function ContinueReading({ book, onOpen, language, t }: ContinueReadingProps) {
  return (
    <section aria-label={t.continueReading}>
      <h2 className="mb-2 text-sm font-medium">{t.continueReading}</h2>
      {book ? (
        <div className="relative flex items-center gap-3">
          <div className="w-10 shrink-0">
            <BookCover book={book} blank />
          </div>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              title={book.title}
              onClick={() => onOpen(book)}
              className="mb-1 line-clamp-2 cursor-pointer text-left text-sm leading-tight after:absolute after:inset-0"
            >
              {book.title}
            </button>
            <BookProgress book={book} language={language} t={t} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">{t.noBookInProgress}</p>
      )}
    </section>
  );
}
