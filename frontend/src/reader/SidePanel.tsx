import type { ReactNode } from "react";
import type { Bookmark } from "../contracts";
import type { Messages } from "../i18n";
import { BookmarkList } from "./BookmarkList";
import { PanelEdge } from "./PanelEdge";
import { PanelStrip, SIDE_TABS, type SideTab } from "./PanelStrip";
import { TocList } from "./TocList";
import type { TocItem } from "./types";

interface SidePanelProps {
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  onClose: () => void;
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
  /** Where the reader is, from 0 to 1, and the time to read the whole book. */
  progress: number;
  bookSeconds: number | null;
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

/** Right panel: the AI terminal, the table of contents, the notes, the notebook or the bookmarks, and the strip to choose. */
export function SidePanel({
  tab,
  onTab,
  onClose,
  ai,
  noteCount,
  notes,
  notebook,
  toc,
  currentHref,
  approximatePages,
  onGoTo,
  progress,
  bookSeconds,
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
  const title = SIDE_TABS.find((each) => each.tab === tab)?.name;
  return (
    <aside
      id="reader-panel"
      aria-label={t.sidePanel}
      className="relative flex shrink-0 border-l border-border bg-card"
      style={{ width }}
    >
      <PanelEdge
        width={width}
        windowWidth={windowWidth}
        onChange={onWidth}
        onCommit={onWidthSaved}
        t={t}
      />
      {tab === "ai" && (
        <div
          id="panel-ai"
          role="tabpanel"
          aria-labelledby="tab-ai"
          className="flex min-w-0 flex-1 flex-col"
        >
          {ai}
        </div>
      )}
      {tab !== "ai" && (
        <div
          id={`panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className="relative flex min-w-0 flex-1 flex-col overflow-y-auto p-3"
        >
          {title && <h2 className="shrink-0 px-2 pt-1 pb-3 font-semibold">{t[title]}</h2>}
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
                    progress={progress}
                    bookSeconds={bookSeconds}
                    t={t}
                  />
                  {paged && approximatePages && (
                    <p className="px-2 pt-2 text-xs text-muted-foreground">
                      {t.approximatePagesHint}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {tab === "bookmarks" && <BookmarkList bookmarks={bookmarks} onBookmark={onBookmark} onRemove={onRemoveBookmark} t={t} />}
        </div>
      )}
      <PanelStrip tab={tab} onTab={onTab} counts={{ notes: noteCount }} onClose={onClose} t={t} />
    </aside>
  );
}
