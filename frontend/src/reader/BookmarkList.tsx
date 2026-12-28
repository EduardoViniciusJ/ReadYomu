import { XIcon } from "lucide-react";
import { IconButton } from "../components/ui/icon-button";
import type { Bookmark } from "../contracts";
import type { Messages } from "../i18n";

interface BookmarkListProps {
  bookmarks: Bookmark[];
  onBookmark: (bookmark: Bookmark) => void;
  onRemove: (id: string) => void;
  t: Messages;
}

export function BookmarkList({ bookmarks, onBookmark, onRemove, t }: BookmarkListProps) {
  if (bookmarks.length === 0) return <p className="p-2 text-sm text-muted-foreground">{t.noBookmarks}</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {bookmarks.map((bookmark) => (
        <li key={bookmark.id} className="flex items-center gap-1">
          <button type="button" className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60" onClick={() => onBookmark(bookmark)}>
            {/* Only a PDF has no text: there the place is the page. */}
            <span className="block truncate">{bookmark.label ?? (bookmark.quote || `${t.page} ${bookmark.segment + 1}`)}</span>
            {bookmark.label && bookmark.quote && <span className="block truncate text-xs text-muted-foreground">{bookmark.quote}</span>}
          </button>
          <IconButton size="icon-xs" aria-label={t.removeBookmark} onClick={() => onRemove(bookmark.id)}>
            <XIcon />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}
