import { BookmarkIcon, ChartColumnIcon, SettingsIcon, ShapesIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { Logo } from "./Logo";
import { NavButton, Section } from "./Nav";
import { countByStatus, type Query } from "./query";
import { SHELF_ICONS, SHELVES } from "./shelves";

/** What is beside the sidebar. */
export type Page = "books" | "canvases" | "vocabulary" | "statistics" | "settings";

interface SidebarProps {
  books: BookSummary[];
  /** The shelf on the screen; `null` when it is a collection or another page. */
  shelf: Query["status"] | null;
  onShelf: (shelf: Query["status"]) => void;
  page: Page;
  onPage: (page: Page) => void;
  /** The list of collections. */
  collections: ReactNode;
  /** Only matters in a narrow window; a wide one always shows the sidebar. */
  open: boolean;
  language: UiLanguage;
  t: Messages;
}

/** The places of the app. The search and the choices are in the pages. */
export function Sidebar({ books, shelf, onShelf, page, onPage, collections, open, language, t }: SidebarProps) {
  const counts = countByStatus(books);
  const shelves = Object.entries(SHELVES) as [Query["status"], keyof Messages][];
  return (
    <aside
      id="sidebar"
      className={`${open ? "flex" : "hidden"} max-h-[70vh] shrink-0 flex-col border-border max-md:border-b md:flex md:max-h-none md:w-58 md:border-r`}
    >
      <p className="flex items-center gap-2.5 px-5 pt-4 pb-4 text-lg font-semibold tracking-tight">
        <Logo />
        ReadYomu
      </p>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3" aria-label={t.library}>
        <Section>
          {shelves.map(([name, label]) => (
            <li key={name}>
              <NavButton Icon={SHELF_ICONS[name]} current={shelf === name} onClick={() => onShelf(name)}>
                {t[label]}{" "}
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{counts[name].toLocaleString(language)}</span>
              </NavButton>
            </li>
          ))}
        </Section>
        <Section title={t.study}>
          <li>
            <NavButton Icon={ShapesIcon} current={page === "canvases"} onClick={() => onPage("canvases")}>
              {t.canvas}
            </NavButton>
          </li>
          <li>
            <NavButton Icon={BookmarkIcon} current={page === "vocabulary"} onClick={() => onPage("vocabulary")}>
              {t.vocabulary}
            </NavButton>
          </li>
          <li>
            <NavButton Icon={ChartColumnIcon} current={page === "statistics"} onClick={() => onPage("statistics")}>
              {t.statistics}
            </NavButton>
          </li>
        </Section>
        {collections}
      </nav>
      <div className="px-3 pt-2 pb-4">
        <NavButton Icon={SettingsIcon} current={page === "settings"} onClick={() => onPage("settings")}>
          {t.settings}
        </NavButton>
      </div>
    </aside>
  );
}
