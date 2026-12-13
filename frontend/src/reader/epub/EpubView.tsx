import type { BookViewProps } from "../types";

/** EPUB and TXT view; foliate-js comes in the next commits. */
export function EpubView({ t }: BookViewProps) {
  return <p className="m-auto p-6 text-muted">{t.comingSoon}</p>;
}
