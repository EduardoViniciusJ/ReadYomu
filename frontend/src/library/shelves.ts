import { BookmarkIcon, BookOpenIcon, CircleCheckIcon, LibraryIcon, type LucideIcon } from "lucide-react";
import type { MessageKey } from "../i18n";
import type { Query } from "./query";

/** Name of each shelf of the library, in the order of the sidebar. */
export const SHELVES: Record<Query["status"], MessageKey> = {
  all: "shelfAll",
  reading: "shelfReading",
  unread: "shelfUnread",
  finished: "shelfFinished",
};

export const SHELF_ICONS: Record<Query["status"], LucideIcon> = {
  all: LibraryIcon,
  reading: BookOpenIcon,
  unread: BookmarkIcon,
  finished: CircleCheckIcon,
};
