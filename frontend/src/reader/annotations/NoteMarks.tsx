import { StickyNoteIcon } from "lucide-react";
import { IconButton } from "../../components/ui/icon-button";
import type { Messages } from "../../i18n";
import type { ShownAnnotation } from "../types";

/** The height of a mark, with a little space. */
const ROW = 34;

interface NoteMarksProps {
  /** In reading order, with the distance from the top, in CSS pixels. */
  marks: { id: string; top: number }[];
  left: string;
  onOpen: (note: ShownAnnotation) => void;
  t: Messages;
}

/** The notes in the margin. Notes at the same height go one below the other. */
export function NoteMarks({ marks, left, onOpen, t }: NoteMarksProps) {
  let free = 0;
  return marks.map(({ id, top }) => {
    const at = Math.max(top, free);
    free = at + ROW;
    return (
      <IconButton
        variant="outline"
        key={id}
        className="absolute"
        style={{ left, top: at }}
        aria-label={t.note}
        onClick={(event) => onOpen({ kind: "note", id, rect: event.currentTarget.getBoundingClientRect() })}
      >
        <StickyNoteIcon />
      </IconButton>
    );
  });
}
