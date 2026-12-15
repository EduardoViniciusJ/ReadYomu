import type { Bookmark } from "../contracts";
import type { Messages } from "../i18n";
import { CloseIcon } from "./icons";
import type { TocItem } from "./types";

interface SidePanelProps {
  /** Null while the book opens. */
  toc: TocItem[] | null;
  currentHref: string | null;
  onGoTo: (href: string) => void;
  bookmarks: Bookmark[];
  onBookmark: (bookmark: Bookmark) => void;
  onRemoveBookmark: (id: string) => void;
  t: Messages;
}

/** Right panel. Only the table of contents works now; AI (T29) and notes (T27) come later. */
export function SidePanel({ toc, currentHref, onGoTo, bookmarks, onBookmark, onRemoveBookmark, t }: SidePanelProps) {
  return (
    <aside id="reader-panel" aria-label={t.sidePanel} className="flex w-90 shrink-0 flex-col border-l border-base-300 bg-base-200">
      <div role="tablist" aria-label={t.sidePanel} className="tabs tabs-border shrink-0 px-2">
        <button type="button" role="tab" disabled aria-selected={false} className="tab" title={t.comingSoon}>
          {t.tabAi}
        </button>
        <button type="button" role="tab" disabled aria-selected={false} className="tab" title={t.comingSoon}>
          {t.tabNotes}
        </button>
        <button type="button" role="tab" id="tab-toc" aria-selected aria-controls="panel-toc" className="tab tab-active">
          {t.tabToc}
        </button>
      </div>
      <div id="panel-toc" role="tabpanel" aria-labelledby="tab-toc" className="min-h-0 flex-1 overflow-y-auto p-2">
        {toc?.length === 0 && <p className="p-2 text-sm text-muted">{t.noToc}</p>}
        {toc && toc.length > 0 && <TocList items={toc} currentHref={currentHref} onGoTo={onGoTo} />}
        <BookmarkList bookmarks={bookmarks} onBookmark={onBookmark} onRemove={onRemoveBookmark} t={t} />
      </div>
    </aside>
  );
}

interface BookmarkListProps {
  bookmarks: Bookmark[];
  onBookmark: (bookmark: Bookmark) => void;
  onRemove: (id: string) => void;
  t: Messages;
}

function BookmarkList({ bookmarks, onBookmark, onRemove, t }: BookmarkListProps) {
  return (
    <section aria-labelledby="bookmarks-title" className="mt-4 border-t border-base-300 pt-3">
      <h2 id="bookmarks-title" className="px-2 pb-1 text-sm font-semibold">
        {t.bookmarks}
      </h2>
      {bookmarks.length === 0 && <p className="p-2 text-sm text-muted">{t.noBookmarks}</p>}
      <ul className="flex flex-col gap-0.5">
        {bookmarks.map((bookmark) => (
          <li key={bookmark.id} className="flex items-center gap-1">
            <button
              type="button"
              className="min-w-0 flex-1 rounded-field px-2 py-1.5 text-left text-sm hover:bg-base-300"
              onClick={() => onBookmark(bookmark)}
            >
              {/* Only a PDF has no text: there the place is the page. */}
              <span className="block truncate">{bookmark.label ?? (bookmark.quote || `${t.page} ${bookmark.segment + 1}`)}</span>
              {bookmark.label && bookmark.quote && <span className="block truncate text-xs text-muted">{bookmark.quote}</span>}
            </button>
            <button
              type="button"
              className="btn btn-square btn-ghost btn-xs"
              aria-label={t.removeBookmark}
              title={t.removeBookmark}
              onClick={() => onRemove(bookmark.id)}
            >
              <CloseIcon />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TocList({ items, currentHref, onGoTo }: { items: TocItem[]; currentHref: string | null; onGoTo: (href: string) => void }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item, index) => (
        <li key={`${index}-${item.href}`}>
          <button
            type="button"
            aria-current={item.href === currentHref ? "location" : undefined}
            className="w-full rounded-field px-2 py-1.5 text-left text-sm hover:bg-base-300 aria-[current]:bg-primary aria-[current]:text-primary-content"
            onClick={() => onGoTo(item.href)}
          >
            {item.label.trim() || "…"}
          </button>
          {item.subitems && item.subitems.length > 0 && (
            <div className="pl-4">
              <TocList items={item.subitems} currentHref={currentHref} onGoTo={onGoTo} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
