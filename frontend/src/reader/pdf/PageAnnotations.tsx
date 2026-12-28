import { useEffect, useRef } from "react";
import type { BookNote, Highlight, PageRect } from "../../contracts";
import type { Messages } from "../../i18n";
import { NoteMarks } from "../annotations/NoteMarks";
import { pulse } from "../highlightNav/flash";
import type { ShownAnnotation } from "../types";
import { type Piece, spotOf } from "./pieces";

const percent = (fraction: number) => `${fraction * 100}%`;

/** The highlights of a page, between its drawing and its text, which is what gets the clicks. */
interface PageHighlightsProps {
  page: number;
  highlights: Highlight[];
  /** The one that blinks; a new object blinks again. */
  flash?: { id: string } | null;
  /** Its frame is on the page, so the view can bring it on screen. */
  onFlash?: (frame: Element) => void;
}

export function PageHighlights({ page, highlights, flash, onFlash }: PageHighlightsProps) {
  return highlights.map(({ id, color, note, anchor }) => {
    const parts = "parts" in anchor ? anchor.parts : [];
    const part = parts.find((one) => one.page === page);
    if (!part) return null;
    const last = part.rects.at(-1);
    const paint = `var(--highlight-${color})`;
    return (
      <div key={id} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ mixBlendMode: "var(--highlight-blend)" as "multiply" }}>
        <div data-highlight={id} className="absolute inset-0" style={{ opacity: "var(--highlight-opacity)" }}>
          {part.rects.map(({ x, y, w, h }, at) => (
            <div key={at} className="absolute" style={{ left: percent(x), top: percent(y), width: percent(w), height: percent(h), background: paint }} />
          ))}
        </div>
        {flash?.id === id && <Flash flash={flash} rects={part.rects} paint={paint} onFlash={onFlash} />}
        {/* It has a note. */}
        {note !== null && last && part === parts.at(-1) && (
          <div
            data-has-note
            className="absolute size-2 -translate-1/2 rounded-full border border-black"
            style={{ left: percent(last.x + last.w), top: percent(last.y), background: paint }}
          />
        )}
      </div>
    );
  });
}

/** A frame around each line of the highlight, blinking. */
function Flash({ flash, rects, paint, onFlash }: { flash: { id: string }; rects: PageRect[]; paint: string; onFlash?: (frame: Element) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    pulse(element);
    onFlash?.(element.firstElementChild ?? element);
  }, [flash, onFlash]);
  return (
    <div ref={frame} data-flash className="absolute inset-0">
      {rects.map(({ x, y, w, h }, at) => (
        <div key={at} className="absolute outline-3 outline-offset-1" style={{ left: percent(x), top: percent(y), width: percent(w), height: percent(h), outlineStyle: "solid", outlineColor: paint }} />
      ))}
    </div>
  );
}

interface PageNotesProps {
  pieces: Piece[];
  /** Which of them this is. */
  index: number;
  /** Of it, in pixels. */
  height: number;
  notes: BookNote[];
  onOpen: (note: ShownAnnotation) => void;
  t: Messages;
}

export function PageNotes({ pieces, index, height, notes, onOpen, t }: PageNotesProps) {
  const marks = notes.flatMap(({ id, anchor }) => {
    if (!anchor || !("page" in anchor) || anchor.page !== pieces[index]?.page) return [];
    const x = anchor.x === undefined ? undefined : anchor.x * 1000;
    const spot = spotOf(pieces, { page: anchor.page, offset: anchor.y * 1000, x });
    return spot.piece === index ? [{ id, top: spot.down * height }] : [];
  });
  return <NoteMarks marks={marks} left="0.25rem" onOpen={onOpen} t={t} />;
}
