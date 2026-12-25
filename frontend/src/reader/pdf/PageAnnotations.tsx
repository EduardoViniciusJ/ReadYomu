import type { BookNote, Highlight } from "../../contracts";
import type { Messages } from "../../i18n";
import { NoteMarks } from "../annotations/NoteMarks";
import type { ShownAnnotation } from "../types";

const percent = (fraction: number) => `${fraction * 100}%`;

/** The highlights of a page, between its drawing and its text, which is what gets the clicks. */
export function PageHighlights({ page, highlights }: { page: number; highlights: Highlight[] }) {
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

interface PageNotesProps {
  page: number;
  /** Of the page, in pixels. */
  height: number;
  notes: BookNote[];
  onOpen: (note: ShownAnnotation) => void;
  t: Messages;
}

export function PageNotes({ page, height, notes, onOpen, t }: PageNotesProps) {
  const marks = notes.flatMap(({ id, anchor }) => (anchor && "page" in anchor && anchor.page === page ? [{ id, top: anchor.y * height }] : []));
  return <NoteMarks marks={marks} left="0.25rem" onOpen={onOpen} t={t} />;
}
