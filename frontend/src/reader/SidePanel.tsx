import { BookmarkIcon, type LucideIcon, NotebookPenIcon, SparklesIcon, StickyNoteIcon, TableOfContentsIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "../components/ui/badge";
import { IconButton } from "../components/ui/icon-button";
import type { Bookmark } from "../contracts";
import type { Messages } from "../i18n";
import { PanelEdge } from "./PanelEdge";
import type { TocItem } from "./types";

export type SideTab = "ai" | "notes" | "notebook" | "toc";

interface SidePanelProps {
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  /** The content of the AI tab. */
  ai: ReactNode;
  /** Highlights and notes of the book. */
  noteCount: number;
  notes: ReactNode;
  /** The free text of the book. */
  notebook: ReactNode;
  /** Null while the book opens. */
  toc: TocItem[] | null;
  currentHref: string | null;
  /** The pages in the table of contents were estimated. */
  approximatePages: boolean;
  onGoTo: (href: string) => void;
  bookmarks: Bookmark[];
  onBookmark: (bookmark: Bookmark) => void;
  onRemoveBookmark: (id: string) => void;
  /** The width the user chose, in CSS pixels; the panel may be narrower in a small window. */
  width: number;
  windowWidth: number;
  /** While the edge moves. */
  onWidth: (width: number) => void;
  /** When it stops: save it. */
  onWidthSaved: (width: number) => void;
  t: Messages;
}

/** Wide enough for the four tabs with their names. */
const ALL_NAMES_WIDTH = 440;

/** Right panel: the AI terminal, the notes, the notebook, and the table of contents with the bookmarks. */
export function SidePanel({
  tab,
  onTab,
  ai,
  noteCount,
  notes,
  notebook,
  toc,
  currentHref,
  approximatePages,
  onGoTo,
  bookmarks,
  onBookmark,
  onRemoveBookmark,
  width,
  windowWidth,
  onWidth,
  onWidthSaved,
  t,
}: SidePanelProps) {
  const paged = toc?.some(function hasPage(item): boolean {
    return Boolean(item.page) || (item.subitems ?? []).some(hasPage);
  });
  // Four names do not fit a narrow panel: there, only the open tab shows its own.
  const narrow = width < ALL_NAMES_WIDTH;
  const tabButton = (name: SideTab, Icon: LucideIcon, label: string, badge?: ReactNode) => (
    <button
      type="button"
      role="tab"
      id={`tab-${name}`}
      aria-selected={tab === name}
      aria-controls={`panel-${name}`}
      className="-mb-px flex h-10 cursor-pointer items-center gap-2 border-b-2 border-transparent px-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-selected:border-primary aria-selected:font-medium aria-selected:text-foreground"
      title={label}
      onClick={() => onTab(name)}
    >
      <Icon />
      <span className={narrow && tab !== name ? "sr-only" : undefined}>{label}</span>
      {badge}
    </button>
  );
  return (
    <aside
      id="reader-panel"
      aria-label={t.sidePanel}
      className="relative flex shrink-0 flex-col border-l border-border bg-card"
      style={{ width }}
    >
      <PanelEdge
        width={width}
        windowWidth={windowWidth}
        onChange={onWidth}
        onCommit={onWidthSaved}
        t={t}
      />
      <div
        role="tablist"
        aria-label={t.sidePanel}
        className="flex shrink-0 border-b border-border px-2"
      >
        {tabButton("ai", SparklesIcon, t.tabAi)}
        {tabButton(
          "notes",
          StickyNoteIcon,
          t.tabNotes,
          noteCount > 0 && (
            <>
              {" "}
              <Badge className="tabular-nums">{noteCount}</Badge>
            </>
          ),
        )}
        {tabButton("notebook", NotebookPenIcon, t.tabNotebook)}
        {tabButton("toc", TableOfContentsIcon, t.tabToc)}
      </div>
      {tab === "ai" && (
        <div
          id="panel-ai"
          role="tabpanel"
          aria-labelledby="tab-ai"
          className="flex min-h-0 flex-1 flex-col"
        >
          {ai}
        </div>
      )}
      {tab !== "ai" && (
        <div
          id={`panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className="relative min-h-0 flex-1 overflow-y-auto p-3"
        >
          {tab === "notes" && notes}
          {tab === "notebook" && notebook}
          {tab === "toc" && (
            <>
              {toc?.length === 0 && (
                <p className="p-2 text-sm text-muted-foreground">{t.noToc}</p>
              )}
              {toc && toc.length > 0 && (
                <>
                  <TocList
                    items={toc}
                    currentHref={currentHref}
                    onGoTo={onGoTo}
                    t={t}
                  />
                  {paged && approximatePages && (
                    <p className="px-2 pt-2 text-xs text-muted-foreground">
                      {t.approximatePagesHint}
                    </p>
                  )}
                </>
              )}
              <BookmarkList
                bookmarks={bookmarks}
                onBookmark={onBookmark}
                onRemove={onRemoveBookmark}
                t={t}
              />
            </>
          )}
        </div>
      )}
    </aside>
  );
}

interface BookmarkListProps {
  bookmarks: Bookmark[];
  onBookmark: (bookmark: Bookmark) => void;
  onRemove: (id: string) => void;
  t: Messages;
}

function BookmarkList({
  bookmarks,
  onBookmark,
  onRemove,
  t,
}: BookmarkListProps) {
  return (
    <section
      aria-labelledby="bookmarks-title"
      className="mt-4 border-t border-border pt-3"
    >
      <h2 id="bookmarks-title" className="flex items-center gap-2 px-2 pb-1 text-sm font-medium">
        <BookmarkIcon />
        {t.bookmarks}
      </h2>
      {bookmarks.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">{t.noBookmarks}</p>
      )}
      <ul className="flex flex-col gap-0.5">
        {bookmarks.map((bookmark) => (
          <li key={bookmark.id} className="flex items-center gap-1">
            <button
              type="button"
              className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60"
              onClick={() => onBookmark(bookmark)}
            >
              {/* Only a PDF has no text: there the place is the page. */}
              <span className="block truncate">
                {bookmark.label ??
                  (bookmark.quote || `${t.page} ${bookmark.segment + 1}`)}
              </span>
              {bookmark.label && bookmark.quote && (
                <span className="block truncate text-xs text-muted-foreground">
                  {bookmark.quote}
                </span>
              )}
            </button>
            <IconButton
              size="icon-xs"
              aria-label={t.removeBookmark}
              onClick={() => onRemove(bookmark.id)}
            >
              <XIcon />
            </IconButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface TocListProps {
  items: TocItem[];
  currentHref: string | null;
  onGoTo: (href: string) => void;
  t: Messages;
}

function TocList({ items, currentHref, onGoTo, t }: TocListProps) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item, index) => (
        <li key={`${index}-${item.href}`}>
          <button
            type="button"
            aria-current={item.href === currentHref ? "location" : undefined}
            className="flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 aria-[current]:bg-accent aria-[current]:font-medium aria-[current]:text-accent-foreground"
            onClick={() => onGoTo(item.href)}
          >
            <span className="min-w-0 flex-1">{item.label.trim() || "…"}</span>
            {item.page && (
              <>
                <span className="sr-only">{`, ${t.page} ${item.page}`}</span>
                <span
                  aria-hidden="true"
                  className="shrink-0 tabular-nums opacity-80"
                >
                  {item.page}
                </span>
              </>
            )}
          </button>
          {item.subitems && item.subitems.length > 0 && (
            <div className="pl-4">
              <TocList
                items={item.subitems}
                currentHref={currentHref}
                onGoTo={onGoTo}
                t={t}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
