import type { MessageKey } from "../i18n";
import type { Query } from "./query";

/** Name of each shelf of the library, in the order of the sidebar. */
export const SHELVES: Record<Query["status"], MessageKey> = {
  all: "shelfAll",
  reading: "shelfReading",
  unread: "shelfUnread",
  finished: "shelfFinished",
};
