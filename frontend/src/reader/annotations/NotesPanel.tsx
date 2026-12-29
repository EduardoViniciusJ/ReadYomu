import { PlusIcon, TriangleAlertIcon, UploadIcon } from "lucide-react";
import { type PointerEvent, useState } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { IconButton } from "../../components/ui/icon-button";
import { errorKey } from "../../errors";
import type { BookFormat, BookLocator, BookNote, Highlight, HighlightColor } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { dragCard } from "../../canvas/dragCard";
import type { CardSource, Point } from "../../canvas/model";
import type { BookPlace } from "../types";
import { UndoAiEdit } from "./AiEdit";
import { COLORS } from "./colors";
import type { Annotations } from "./useAnnotations";

/** A highlight or a note, as the panel lists them. */
type Item = { kind: "highlight"; item: Highlight } | { kind: "note"; item: BookNote };

interface NotesPanelProps {
  format: BookFormat;
  highlights: Highlight[];
  notes: BookNote[];
  onGoTo: (place: Omit<BookPlace, "quote">) => void;
  /** Resolves to false when the user gave up. */
  onExport: () => Promise<boolean>;
  onUndoAiEdit: Annotations["undoAiEdit"];
  /** With the board open: puts the entry on it, where it was dropped or in the middle. */
  onAddCard?: (source: CardSource, at?: Point) => void;
  t: Messages;
}

/** Everything the user marked in the book, in the order of the book. */
export function NotesPanel({ format, highlights, notes, onGoTo, onExport, onUndoAiEdit, onAddCard, t }: NotesPanelProps) {
  const [color, setColor] = useState<HighlightColor | null>(null);
  const [withNote, setWithNote] = useState(false);
  const [exported, setExported] = useState<MessageKey | null>(null);
  const all = inBookOrder(highlights, notes);
  const shown = all.filter((entry) => matches(entry, color, withNote));
  const exportNotes = () => {
    setExported(null);
    onExport().then(
      (saved) => setExported(saved ? "notesExported" : null),
      (reason: unknown) => setExported(errorKey(reason)),
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 px-2">
        <Button onClick={exportNotes}>
          <UploadIcon />
          {t.exportMarkdown}
        </Button>
        {exported && (
          <p role={exported === "notesExported" ? "status" : "alert"} className={`text-xs ${exported === "notesExported" ? "text-muted-foreground" : "text-destructive"}`}>
            {t[exported]}
          </p>
        )}
      </div>
      <div role="group" aria-label={t.filterByColor} className="flex flex-wrap items-center gap-1.5 px-2">
        <Button variant="ghost" size="xs" chosen={color === null} aria-pressed={color === null} onClick={() => setColor(null)}>
          {t.allColors}
        </Button>
        {COLORS.map(({ color: each, name }) => (
          <button
            key={each}
            type="button"
            aria-label={t[name]}
            title={t[name]}
            aria-pressed={color === each}
            className="swatch"
            data-color={each}
            onClick={() => setColor(color === each ? null : each)}
          />
        ))}
      </div>
      <label className="flex items-center gap-2 px-2 text-sm">
        <Checkbox checked={withNote} onChange={(event) => setWithNote(event.target.checked)} />
        {t.onlyWithNote}
      </label>
      {all.length === 0 && <p className="p-2 text-sm text-muted-foreground">{t.noAnnotations}</p>}
      {all.length > 0 && shown.length === 0 && <p className="p-2 text-sm text-muted-foreground">{t.noAnnotationsFiltered}</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((entry) => (
          <li key={`${entry.kind}-${entry.item.id}`} className={onAddCard && "flex flex-wrap items-start gap-1"}>
            <Entry entry={entry} format={format} onGoTo={onGoTo} onAddCard={onAddCard} t={t} />
            {onAddCard && (
              <IconButton
                size="icon-xs"
                hint={t.addToCanvas}
                className="mt-1"
                aria-label={`${t.addToCanvas}: ${textOf(entry).slice(0, 60)}`}
                onClick={() => onAddCard({ kind: entry.kind, id: entry.item.id })}
              >
                <PlusIcon />
              </IconButton>
            )}
            {entry.item.aiEdit && (
              <UndoAiEdit
                edit={entry.item.aiEdit}
                text={textOf(entry)}
                onUndo={(editId, confirmed) => onUndoAiEdit(entry.kind, entry.item.id, editId, confirmed)}
                t={t}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const textOf = (entry: Item) => (entry.kind === "highlight" ? entry.item.quote : entry.item.body);

function Entry({ entry, format, onGoTo, onAddCard, t }: { entry: Item } & Pick<NotesPanelProps, "format" | "onGoTo" | "onAddCard" | "t">) {
  const target = placeOf(entry.item);
  const highlight = entry.kind === "highlight" ? entry.item : null;
  const note = highlight ? highlight.note : (entry.item as BookNote).body;
  const content = (
    <>
      {highlight && <span className="line-clamp-3 block font-serif">{highlight.quote}</span>}
      {note && <span className={`line-clamp-4 block whitespace-pre-line ${highlight ? "mt-1 text-muted-foreground" : ""}`}>{note}</span>}
      <span className="mt-1 block text-xs text-muted-foreground">
        {entry.item.source === "ai" && (
          <Badge className="mr-1.5" title={t.madeByAi}>
            {t.madeByAiShort}
          </Badge>
        )}
        {entry.item.aiEdit && <Badge className="mr-1.5">{t.editedByAi}</Badge>}
        {where(entry.item, format, t)}
      </span>
      {highlight?.orphan && (
        <span role="note" className="mt-1 flex items-center gap-1.5 text-xs">
          <TriangleAlertIcon className="size-3.5" />
          {t.textNotFound}
        </span>
      )}
    </>
  );
  const look = `slip block w-full px-3 py-2.5 text-left text-sm leading-normal ${onAddCard ? "min-w-0 flex-1 select-none" : ""}`;
  const drag = onAddCard && {
    onPointerDown: (event: PointerEvent<HTMLElement>) => dragCard(event, { kind: entry.kind, id: entry.item.id }, textOf(entry), onAddCard),
  };
  const color = highlight ? { "data-color": highlight.color } : {};
  if (!target) {
    return (
      <div className={`${look} ${highlight ? "note-color" : ""}`} {...color} {...drag}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" className={`${look} cursor-pointer ${highlight ? "note-color" : ""}`} {...color} {...drag} onClick={() => onGoTo(target)}>
      {content}
    </button>
  );
}

/** What tells where a highlight, a note or a page of the canvas is. */
export type Placed = Pick<BookNote, "segment" | "offset" | "chapter" | "page" | "publisherPage"> & { anchor: Highlight["anchor"] | BookNote["anchor"] };

/** The page the publisher printed, else the exact one of a PDF, else the estimate. */
function pageName(item: Placed, format: BookFormat, t: Messages): string | null {
  if (item.publisherPage) return `${t.pageShort} ${item.publisherPage}`;
  return item.page === null ? null : `${t.pageShort} ${format === "pdf" ? "" : "≈"}${item.page}`;
}

/** The chapter and the page; a note of the whole book says so. */
export function where(item: Placed, format: BookFormat, t: Messages): string {
  if (item.segment === null) return t.wholeBook;
  return [item.chapter, pageName(item, format, t)].filter(Boolean).join(" · ");
}

/** Where a click takes the reader; null for a note of the whole book. */
export function placeOf(item: Placed): Omit<BookPlace, "quote"> | null {
  if (item.segment === null || item.offset === null) return null;
  const cfi = item.anchor && "cfi" in item.anchor ? item.anchor.cfi : "";
  const x = acrossOf(item);
  return { segment: item.segment, offset: item.offset, cfi, ...(x !== null && { x }) };
}

/** In a PDF, how far across the page it is: a sheet may be split in two. */
function acrossOf({ anchor }: Placed): number | null {
  const first = anchor && "parts" in anchor ? anchor.parts[0]?.rects[0] : undefined;
  const x = first ? first.x + first.w / 2 : anchor && "page" in anchor ? anchor.x : undefined;
  return x === undefined ? null : Math.round(x * 1000);
}

function matches({ kind, item }: Item, color: HighlightColor | null, withNote: boolean): boolean {
  if (kind === "note") return color === null;
  return (color === null || item.color === color) && (!withNote || Boolean(item.note));
}

/** The same order as the exported file: the notes of the whole book, then the book; the highlight first in the same place. */
export function inBookOrder(highlights: Highlight[], notes: BookNote[]): Item[] {
  const whole = notes.filter((note) => note.segment === null).map((item): Item => ({ kind: "note", item }));
  const placed: Item[] = [
    ...highlights.map((item): Item => ({ kind: "highlight", item })),
    ...notes.filter((note) => note.segment !== null).map((item): Item => ({ kind: "note", item })),
  ];
  const at = ({ item }: Item): BookLocator => ({ segment: item.segment ?? 0, offset: item.offset ?? 0 });
  const rank = (entry: Item) => (entry.kind === "highlight" ? 0 : 1);
  placed.sort((a, b) => at(a).segment - at(b).segment || at(a).offset - at(b).offset || rank(a) - rank(b));
  return [...whole, ...placed];
}
