import { BookAIcon, ChartColumnIcon, PresentationIcon, SearchIcon, SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { version } from "../../package.json";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { LogoIcon } from "./icons";
import { NAV_LINE, NavButton, Section } from "./Nav";
import { countByStatus, type Query } from "./query";
import { SHELF_ICONS, SHELVES } from "./shelves";

interface SidebarProps {
  books: BookSummary[];
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  /** The books on the screen are from a collection, not a shelf. */
  inCollection: boolean;
  /** The list of collections. */
  collections: ReactNode;
  /** The search in every book is on the screen, not a shelf. */
  inSearch: boolean;
  onSearch: () => void;
  /** The statistics are on the screen, not a shelf. */
  inStatistics: boolean;
  onStatistics: () => void;
  /** The list of canvases is on the screen, not a shelf. */
  inCanvases: boolean;
  onCanvases: () => void;
  /** The settings are on the screen, not a shelf. */
  inSettings: boolean;
  onSettings: () => void;
  /** Only matters in a narrow window; a wide one always shows the sidebar. */
  open: boolean;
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
  inSearch,
  onSearch,
  inStatistics,
  onStatistics,
  inCanvases,
  onCanvases,
  inSettings,
  onSettings,
  open,
  language,
  t,
  children,
}: SidebarProps) {
  return (
    <aside
      id="sidebar"
      className={`${open ? "flex" : "hidden"} max-h-[70vh] shrink-0 flex-col border-border bg-card text-secondary-content max-md:border-b md:flex md:max-h-none md:w-64 md:border-r`}
    >
      <div className="p-3">
        <p className="mb-3 flex items-center gap-2.5 px-1 pt-1 text-lg font-semibold tracking-tight">
          <LogoIcon />
          ReadYomu
          <span className="ml-auto text-xs font-normal tracking-normal text-muted-foreground">
            {t.appVersion} {version}
          </span>
        </p>
        <label className="input input-sm w-full text-muted-foreground focus-within:text-foreground">
          <SearchIcon />
          <input
            type="search"
            className="placeholder:text-muted-foreground placeholder:opacity-100"
            aria-label={t.search}
            placeholder={t.search}
            value={query.text}
            onChange={(event) => onQuery({ text: event.target.value })}
          />
        </label>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pt-1" aria-label={t.library}>
        <div className="mb-5" title="Ctrl+Shift+F">
          <NavButton Icon={SearchIcon} current={inSearch} onClick={onSearch}>
            {t.searchBooks}
          </NavButton>
        </div>
        <Shelves
          books={books}
          shown={inStatistics || inSettings || inSearch || inCanvases || inCollection ? null : query.status}
          onQuery={onQuery}
          language={language}
          t={t}
        />
        <Section title={t.study}>
          <li>
            <button type="button" disabled title={t.comingSoon} className={`${NAV_LINE} text-muted-foreground opacity-50`}>
              <BookAIcon />
              {t.vocabulary}
            </button>
          </li>
          <li>
            <NavButton Icon={PresentationIcon} current={inCanvases} onClick={onCanvases}>
              {t.canvas}
            </NavButton>
          </li>
          <li>
            <NavButton Icon={ChartColumnIcon} current={inStatistics} onClick={onStatistics}>
              {t.statistics}
            </NavButton>
          </li>
        </Section>
        {collections}
      </nav>

      <div className="flex flex-col gap-2 border-t border-border p-3">
        <NavButton Icon={SettingsIcon} current={inSettings} onClick={onSettings}>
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
            <span className="ml-auto text-xs text-muted-foreground">{counts[shelf].toLocaleString(language)}</span>
          </NavButton>
        </li>
      ))}
    </Section>
  );
}
