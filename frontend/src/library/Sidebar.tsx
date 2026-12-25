import type { ReactNode } from "react";
import { version } from "../../package.json";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { BookProgress } from "./BookMeta";
import { GearIcon, LogoIcon, SearchIcon, StatisticsIcon, VocabularyIcon } from "./icons";
import { NAV_LINE, NavButton, Section } from "./Nav";
import { bookToContinue, countByStatus, type Query } from "./query";
import { SHELF_ICONS, SHELVES } from "./shelves";

interface SidebarProps {
  books: BookSummary[];
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  /** The books on the screen are from a collection, not a shelf. */
  inCollection: boolean;
  /** The list of collections. */
  collections: ReactNode;
  /** The statistics are on the screen, not a shelf. */
  inStatistics: boolean;
  onStatistics: () => void;
  /** The settings are on the screen, not a shelf. */
  inSettings: boolean;
  onSettings: () => void;
  /** Only matters in a narrow window; a wide one always shows the sidebar. */
  open: boolean;
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
  /** Language and theme. */
  children: ReactNode;
}

export function Sidebar({
  books,
  query,
  onQuery,
  inCollection,
  collections,
  inStatistics,
  onStatistics,
  inSettings,
  onSettings,
  open,
  onOpen,
  language,
  t,
  children,
}: SidebarProps) {
  return (
    <aside
      id="sidebar"
      className={`${open ? "flex" : "hidden"} max-h-[70vh] shrink-0 flex-col border-base-300 bg-secondary text-secondary-content max-md:border-b md:flex md:max-h-none md:w-64 md:border-r`}
    >
      <div className="p-3">
        <p className="mb-3 flex items-center gap-2.5 px-1 pt-1 text-lg font-semibold tracking-tight">
          <LogoIcon />
          ReadYomu
          <span className="ml-auto text-xs font-normal tracking-normal text-muted">
            {t.appVersion} {version}
          </span>
        </p>
        <label className="input input-sm w-full text-muted focus-within:text-base-content">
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

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pt-1" aria-label={t.library}>
        <Shelves
          books={books}
          shown={inStatistics || inSettings || inCollection ? null : query.status}
          onQuery={onQuery}
          language={language}
          t={t}
        />
        <Section title={t.study}>
          <li>
            <button type="button" disabled title={t.comingSoon} className={`${NAV_LINE} text-muted opacity-50`}>
              <VocabularyIcon />
              {t.vocabulary}
            </button>
          </li>
          <li>
            <NavButton Icon={StatisticsIcon} current={inStatistics} onClick={onStatistics}>
              {t.statistics}
            </NavButton>
          </li>
        </Section>
        {collections}
      </nav>

      <div className="flex flex-col gap-2 border-t border-base-300 p-3">
        <ContinueReading book={bookToContinue(books)} onOpen={onOpen} language={language} t={t} />
        <NavButton Icon={GearIcon} current={inSettings} onClick={onSettings}>
          {t.settings}
        </NavButton>
        <div className="pl-2.5 text-sm">{children}</div>
      </div>
    </aside>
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
          <NavButton Icon={SHELF_ICONS[shelf]} current={shown === shelf} onClick={() => onQuery({ status: shelf })}>
            {t[name]}{" "}
            <span className="ml-auto text-xs text-muted">{counts[shelf].toLocaleString(language)}</span>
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
      <h2 className="mb-1.5 px-2.5 text-xs font-medium text-muted">{t.continueReading}</h2>
      {book ? (
        <div className="slip relative flex items-center gap-3 p-2.5">
          <div className="w-9 shrink-0">
            <BookCover book={book} blank />
          </div>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              title={book.title}
              onClick={() => onOpen(book)}
              className="mb-1.5 line-clamp-2 cursor-pointer text-left text-sm leading-tight font-medium after:absolute after:inset-0"
            >
              {book.title}
            </button>
            <BookProgress book={book} language={language} t={t} />
          </div>
        </div>
      ) : (
        <p className="px-2.5 text-sm text-muted">{t.noBookInProgress}</p>
      )}
    </section>
  );
}
