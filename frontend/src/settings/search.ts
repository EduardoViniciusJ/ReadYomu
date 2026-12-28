import type { MessageKey, Messages } from "../i18n";
import { plain } from "../library/query";

/** Whether every word typed is somewhere in these texts, accents aside. */
export function matches(query: string, words: MessageKey[], t: Messages): boolean {
  const text = plain(words.map((word) => t[word]).join(" "));
  return plain(query)
    .split(/\s+/)
    .every((typed) => text.includes(typed));
}
