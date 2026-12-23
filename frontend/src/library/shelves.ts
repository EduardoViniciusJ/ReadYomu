import type { MessageKey } from "../i18n";
import { BooksIcon, FinishedIcon, type IconType, ReadingIcon, UnreadIcon } from "./icons";
import type { Query } from "./query";

/** Name of each shelf of the library, in the order of the sidebar. */
export const SHELVES: Record<Query["status"], MessageKey> = {
  all: "shelfAll",
  reading: "shelfReading",
  unread: "shelfUnread",
  finished: "shelfFinished",
};

export const SHELF_ICONS: Record<Query["status"], IconType> = {
  all: BooksIcon,
  reading: ReadingIcon,
  unread: UnreadIcon,
  finished: FinishedIcon,
};
