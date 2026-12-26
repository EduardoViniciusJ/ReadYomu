import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import { Input } from "../components/ui/input";
import type { Backend, BookSummary, SearchHit } from "../contracts";
import type { Messages } from "../i18n";
import { occurrenceOf, useSearch } from "./useSearch";

/** Rust refuses longer ones. */
const MAX_QUERY = 200;

interface SearchPanelProps {
  backend: Backend;
  book: BookSummary;
  onShow: (hit: SearchHit, occurrence: number) => void;
  onClose: () => void;
  t: Messages;
  /** Searched as soon as the panel shows (command palette). */
  initialQuery?: string;
}

/** Search in the book, in the place of the side panel (UI-SPEC "Busca"). */
export function SearchPanel({ backend, book, onShow, onClose, t, initialQuery = "" }: SearchPanelProps) {
  const { found, loading, error, search, more } = useSearch(backend, book.id);
  const [query, setQuery] = useState(initialQuery.slice(0, MAX_QUERY));
  const [current, setCurrent] = useState(-1);
  const hits = found?.hits ?? [];

  const show = (index: number, list = hits) => {
    const hit = list[index];
    if (!hit) return;
    setCurrent(index);
    onShow(hit, occurrenceOf(list, index));
  };
  const run = async () => {
    if (!query.trim()) return;
    setCurrent(-1);
    const first = await search(query);
    if (first) show(0, first);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run();
  };
  useEffect(() => {
    if (initialQuery) void run();
    // Only when the panel shows; the Reader remounts it for another query.
  }, []);
  const next = async () => {
    if (current + 1 < hits.length) return show(current + 1);
    const longer = await more();
    if (longer) show(current + 1, longer);
  };

  return (
    <aside
      id="reader-panel"
      aria-label={t.searchBook}
      className="flex w-90 shrink-0 flex-col border-l border-border bg-card"
    >
      <div className="flex shrink-0 items-center gap-2 h-14 border-b border-border px-3">
        <form role="search" onSubmit={submit} className="min-w-0 flex-1">
          <Input
            type="search"
            // The user just asked to search.
            autoFocus
            maxLength={MAX_QUERY}
            aria-label={t.searchBook}
            placeholder={t.searchBook}
            className="w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <IconButton aria-label={t.closeSearch} onClick={onClose}>
          <XIcon />
        </IconButton>
      </div>
      {hits.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 px-3 py-1 text-sm text-muted-foreground">
          <span role="status" className="flex-1 tabular-nums">
            {current + 1} {t.pageOf} {hits.length}
            {found?.nextCursor && "+"}
          </span>
          <IconButton
            aria-label={t.previousResult}
            disabled={current <= 0}
            onClick={() => show(current - 1)}
          >
            <ChevronUpIcon />
          </IconButton>
          <IconButton
            aria-label={t.nextResult}
            disabled={loading || (current + 1 >= hits.length && !found?.nextCursor)}
            onClick={() => void next()}
          >
            <ChevronDownIcon />
          </IconButton>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error && (
          <p role="alert" className="p-2 text-sm text-destructive">
            {t[error]}
          </p>
        )}
        {found && hits.length === 0 && (
          <p role="status" className="p-2 text-sm text-muted-foreground">
            {t.noResults}
          </p>
        )}
        <ol aria-label={t.searchResults} className="flex flex-col gap-0.5">
          {hits.map((hit, index) => (
            <li key={index}>
              <button
                type="button"
                aria-current={index === current || undefined}
                className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 aria-[current]:bg-accent"
                onClick={() => show(index)}
              >
                {book.format === "pdf" && (
                  <span className="block text-xs text-muted-foreground">
                    {t.page} {hit.locator.segment + 1}
                  </span>
                )}
                {hit.snippet.before}
                <mark className="rounded-xs bg-found text-found-foreground">{hit.snippet.match}</mark>
                {hit.snippet.after}
              </button>
            </li>
          ))}
        </ol>
        {found?.nextCursor && (
          <Button variant="ghost" className="mt-2 w-full" disabled={loading} onClick={() => void more()}>
            {t.moreResults}
          </Button>
        )}
      </div>
    </aside>
  );
}
