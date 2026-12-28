import { type Ref, useImperativeHandle, useMemo, useRef } from "react";
import type { HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import { COLORS, lastColor, rememberColor } from "../annotations/colors";
import { HighlightMenu, SelectionMenu } from "../annotations/menus";
import { NoteForm } from "../annotations/NoteForm";
import type { Annotations } from "../annotations/useAnnotations";
import type { Mark, SpeedSentence } from "./types";
import type { Word } from "./words";

/** The keys that work on the sentence. */
export interface SentenceKeys {
  /** False when the key does nothing here. */
  press(key: string): boolean;
}

interface PausedSentenceProps {
  ref: Ref<SentenceKeys>;
  sentence: SpeedSentence;
  words: Word[];
  at: number;
  marks: Mark[];
  annotations: Annotations;
  writing: boolean;
  onWrite: () => void;
  /** Closes the note; the keyboard goes back to the reading. */
  onDone: () => void;
  t: Messages;
}

/** The whole sentence, to highlight it or to write a note. */
export function PausedSentence({ ref, sentence, words, at, marks, annotations, writing, onWrite, onDone, t }: PausedSentenceProps) {
  const saving = useRef(false);
  const place = useMemo(() => sentence.place(), [sentence]);
  const highlightOf = (id: string) => annotations.highlights.find((highlight) => highlight.id === id);
  // Already highlighted as a whole: that one changes, instead of another over it.
  const whole = marks.find(({ start, end }) => start <= 0 && end >= sentence.text.length);
  const highlight = whole && highlightOf(whole.id);

  /** One at a time: a second press before the disk answers would make two. */
  const once = async (save: () => Promise<boolean>) => {
    if (saving.current) return false;
    saving.current = true;
    const saved = await save();
    saving.current = false;
    return saved;
  };
  const paint = (color: HighlightColor) => {
    rememberColor(color);
    if (highlight) void once(() => annotations.setColor(highlight.id, color));
    else if (place) void once(() => annotations.highlight(place, color, null));
  };
  const saveNote = async (text: string) => {
    const saved = await once(async () => {
      if (highlight) return annotations.setHighlightNote(highlight.id, text);
      return place ? annotations.highlight(place, lastColor(), text) : false;
    });
    if (saved) onDone();
  };
  const canWrite = Boolean(highlight ?? place);
  useImperativeHandle(ref, () => ({
    press(key) {
      if (writing || !canWrite) return false;
      const chosen = COLORS[Number(key) - 1];
      if (chosen) paint(chosen.color);
      else if (key === "n") onWrite();
      else return false;
      return true;
    },
  }));

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4">
      <p className="text-center text-lg leading-relaxed wrap-anywhere">
        {words.map(({ text, start, end }, index) => {
          const over = marks.find((mark) => mark.start < end && mark.end > start);
          const color = over && highlightOf(over.id)?.color;
          const gap = sentence.text.slice(words[index - 1]?.end ?? 0, start);
          return (
            <span key={start}>
              {gap}
              <span
                aria-current={index === at ? "location" : undefined}
                className={index === at ? "rounded-sm bg-current/15 outline-2 outline-current/15" : undefined}
                style={color && { textDecoration: `underline 0.15em var(--highlight-${color})`, textUnderlineOffset: "0.25em" }}
              >
                {text}
              </span>
            </span>
          );
        })}
      </p>
      <div className="rounded-lg border border-border bg-popover p-1.5 font-sans text-popover-foreground">
        {writing ? (
          <NoteForm text={highlight?.note ?? ""} canBeEmpty={Boolean(highlight?.note)} onChanged={() => {}} onSave={saveNote} onCancel={onDone} t={t} />
        ) : highlight ? (
          <HighlightMenu
            highlight={highlight}
            onPaint={paint}
            onWrite={onWrite}
            onDelete={() => void once(() => annotations.removeHighlight(highlight.id)).then(onDone)}
            t={t}
          />
        ) : (
          <SelectionMenu
            selection={{ place, text: sentence.text, rect: new DOMRect() }}
            onPaint={paint}
            onWrite={onWrite}
            onDone={onDone}
            t={t}
          />
        )}
      </div>
    </div>
  );
}
