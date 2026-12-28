import { CheckIcon } from "lucide-react";
import { useId } from "react";
import { Progress } from "../components/ui/progress";
import type { Messages } from "../i18n";
import { duration } from "../stats/days";
import { type EntryProgress, tocProgress } from "./tocProgress";
import type { TocItem } from "./types";

interface TocListProps {
  items: TocItem[];
  currentHref: string | null;
  onGoTo: (href: string) => void;
  /** Where the reader is, from 0 to 1; not a number while the book has no place yet. */
  progress: number;
  /** Time to read the whole book; null while there is too little reading to tell. */
  bookSeconds: number | null;
  t: Messages;
}

/** The table of contents, each entry with how much of it was read and the time left in it. */
export function TocList({ items, progress, bookSeconds, ...rest }: TocListProps) {
  return <Entries items={items} found={tocProgress(items, progress, bookSeconds)} {...rest} />;
}

type EntriesProps = Pick<TocListProps, "items" | "currentHref" | "onGoTo" | "t"> & { found: Map<TocItem, EntryProgress> };

function Entries({ items, found, currentHref, onGoTo, t }: EntriesProps) {
  const id = useId();
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item, index) => {
        const entry = found.get(item);
        const described = `${id}-${index}`;
        return (
          <li key={`${index}-${item.href}`}>
            <button
              type="button"
              aria-current={item.href === currentHref ? "location" : undefined}
              aria-describedby={entry ? described : undefined}
              className="flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 aria-[current]:bg-accent aria-[current]:font-medium aria-[current]:text-accent-foreground"
              onClick={() => onGoTo(item.href)}
            >
              <span className="min-w-0 flex-1">{item.label.trim() || "…"}</span>
              {item.page && (
                <>
                  <span className="sr-only">{`, ${t.page} ${item.page}`}</span>
                  <span aria-hidden="true" className="shrink-0 tabular-nums opacity-80">
                    {item.page}
                  </span>
                </>
              )}
            </button>
            {entry && <EntryState id={described} entry={entry} t={t} />}
            {item.subitems && item.subitems.length > 0 && (
              <div className="pl-4">
                <Entries items={item.subitems} found={found} currentHref={currentHref} onGoTo={onGoTo} t={t} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function EntryState({ id, entry: { done, secondsLeft }, t }: { id: string; entry: EntryProgress; t: Messages }) {
  const complete = done === 1 && secondsLeft === null;
  return (
    <div className="flex items-center gap-2 px-2 pt-0.5 pb-1.5 text-xs text-muted-foreground">
      {/* The text beside it says the same. */}
      <Progress aria-hidden="true" className="h-1 min-w-0 flex-1" value={done} max={1} />
      <p id={id} className="flex shrink-0 items-center gap-1 tabular-nums">
        {complete ? (
          <>
            <CheckIcon aria-hidden="true" className="size-3" />
            {t.tocRead}
          </>
        ) : (
          <>
            {Math.round(done * 100)}%{/* The same words and minimum as the footer. */}
            {secondsLeft !== null && ` · ${t.timeLeft} ${duration(Math.max(secondsLeft, 60))}`}
          </>
        )}
      </p>
    </div>
  );
}
