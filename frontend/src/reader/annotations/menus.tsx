import { CopyIcon, HighlighterIcon, StickyNoteIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Point } from "../../canvas/model";
import { PullPassage } from "../../canvas/PullButtons";
import type { Highlight, HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import type { BookSelection } from "../types";
import { useColorNames } from "./ColorNames";
import { COLORS, lastColor } from "./colors";

interface SelectionMenuProps {
  selection: BookSelection;
  onPaint: (color: HighlightColor) => void;
  onWrite: () => void;
  onPull?: (at?: Point) => void;
  onDone: () => void;
  /** Whatever the place: it only needs the text. */
  translate?: ReactNode;
  /** Shown after the others, when the place of the selection is known. */
  extra?: ReactNode;
  t: Messages;
}

/** For text just selected: a bar like an e-reader's. */
export function SelectionMenu({ selection, onPaint, onWrite, onPull, onDone, translate, extra, t }: SelectionMenuProps) {
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = () => navigator.clipboard.writeText(selection.text).then(onDone, () => setCopyFailed(true));
  const last = lastColor();
  const { nameOf } = useColorNames(t);
  return (
    // Pressing a button must not undo the selection.
    <div className="flex flex-col gap-2" onMouseDown={(event) => event.preventDefault()}>
      <div className="flex flex-wrap items-center gap-1">
        {selection.place && (
          <>
            <Action icon={<HighlighterIcon />} label={t.highlight} title={`${t.highlight}: ${nameOf(last)}`} onClick={() => onPaint(last)} />
            <Swatches chosen={null} onPaint={onPaint} t={t} />
            <Line />
            <Action icon={<StickyNoteIcon />} label={t.note} name={t.writeNote} title={`${t.writeNote} (N)`} onClick={onWrite} />
            {onPull && <PullPassage text={selection.text} onPull={onPull} t={t} />}
          </>
        )}
        {selection.text && <Action icon={<CopyIcon />} label={t.copy} title={`${t.copy} (Ctrl+C)`} onClick={() => void copy()} />}
        {selection.text && translate}
        {selection.place && extra}
      </div>
      {!selection.place && <p className="px-2 pb-1 text-xs text-muted-foreground">{t[selection.whyNot ?? "fixedLayoutNoHighlight"]}</p>}
      {copyFailed && (
        <p role="alert" className="px-2 pb-1 text-xs text-destructive">
          {t.copyFailed}
        </p>
      )}
    </div>
  );
}

interface HighlightMenuProps {
  highlight: Highlight;
  onPaint: (color: HighlightColor) => void;
  onWrite: () => void;
  onDelete: () => void;
  t: Messages;
}

export function HighlightMenu({ highlight, onPaint, onWrite, onDelete, t }: HighlightMenuProps) {
  const { color, note } = highlight;
  return (
    <div className="flex flex-col gap-2">
      {note && <NoteText text={note} />}
      <Buttons
        onWrite={onWrite}
        writeName={note ? t.editNote : t.writeNote}
        onDelete={onDelete}
        deleteName={t.deleteHighlight}
        question={note ? t.deleteWithNote : null}
        t={t}
      >
        <Swatches chosen={color} onPaint={onPaint} t={t} />
        <Line />
      </Buttons>
    </div>
  );
}

export function NoteMenu({ text, onWrite, onDelete, t }: { text: string; onWrite: () => void; onDelete: () => void; t: Messages }) {
  return (
    <div className="flex flex-col gap-2">
      <NoteText text={text} />
      <Buttons onWrite={onWrite} writeName={t.editNote} onDelete={onDelete} deleteName={t.deleteNote} question={t.deleteNoteSure} t={t} />
    </div>
  );
}

/** Plain text, whatever is written in it. */
function NoteText({ text }: { text: string }) {
  return <p className="max-h-40 overflow-y-auto px-2 pt-1 wrap-anywhere whitespace-pre-wrap">{text}</p>;
}

interface ButtonsProps {
  onWrite: () => void;
  writeName: string;
  onDelete: () => void;
  deleteName: string;
  /** Asked before deleting something the user wrote. */
  question: string | null;
  /** Shown before the buttons. */
  children?: ReactNode;
  t: Messages;
}

function Buttons({ onWrite, writeName, onDelete, deleteName, question, children, t }: ButtonsProps) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div role="group" aria-label={question ?? undefined} className="flex flex-col gap-2 px-2 pb-1">
        <p>{question}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" autoFocus onClick={() => setAsking(false)}>
            {t.cancel}
          </Button>
          <Button variant="destructive" onClick={onDelete}>
            {t.delete}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {children}
      <Action icon={<StickyNoteIcon />} label={t.note} name={writeName} title={`${writeName} (N)`} onClick={onWrite} />
      <Action icon={<Trash2Icon />} label={t.delete} name={deleteName} title={deleteName} onClick={question ? () => setAsking(true) : onDelete} />
    </div>
  );
}

interface ActionProps {
  icon: ReactNode;
  /** Shown under the icon. */
  label: string;
  /** For screen readers, when the label alone is too short. */
  name?: string;
  title: string;
  onClick: () => void;
}

/** Icon on top, name below. */
export function Action({ icon, label, name, title, onClick }: ActionProps) {
  return (
    <Button
      variant="ghost"
      size="default"
      className="h-auto min-w-16 flex-col gap-1 px-2 py-1.5 text-xs font-normal [&>svg]:size-5"
      aria-label={name}
      title={title}
      onClick={onClick}
    >
      {icon}
      {label}
    </Button>
  );
}

function Line() {
  return <span aria-hidden="true" className="mx-1 h-8 border-l border-border" />;
}

/** The five colors. The keys 1 to 5 paint too: they are in the name, so the color is not the only sign. */
export function Swatches({ chosen, onPaint, t }: { chosen: HighlightColor | null; onPaint: (color: HighlightColor) => void; t: Messages }) {
  const { nameOf } = useColorNames(t);
  return (
    <div role="group" aria-label={t.highlightColor} className="flex items-center gap-1.5 px-1">
      {COLORS.map(({ color }, index) => (
        <button
          key={color}
          type="button"
          aria-label={`${nameOf(color)} (${index + 1})`}
          aria-keyshortcuts={String(index + 1)}
          aria-pressed={chosen === null ? undefined : color === chosen}
          title={`${nameOf(color)} (${index + 1})`}
          className="swatch"
          data-color={color}
          onClick={() => onPaint(color)}
        />
      ))}
    </div>
  );
}
