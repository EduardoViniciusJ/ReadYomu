import { type ReactNode, useState } from "react";
import type { Highlight, HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import type { BookSelection } from "../types";
import { COLORS } from "./colors";

interface SelectionMenuProps {
  selection: BookSelection;
  onPaint: (color: HighlightColor) => void;
  onWrite: () => void;
  onDone: () => void;
  t: Messages;
}

/** For text just selected. */
export function SelectionMenu({ selection, onPaint, onWrite, onDone, t }: SelectionMenuProps) {
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = () => navigator.clipboard.writeText(selection.text).then(onDone, () => setCopyFailed(true));
  return (
    // Pressing a button must not undo the selection.
    <div className="flex flex-col gap-2" onMouseDown={(event) => event.preventDefault()}>
      <div className="flex flex-wrap items-center gap-1">
        {selection.place && (
          <>
            <Swatches chosen={null} onPaint={onPaint} t={t} />
            <Action onClick={onWrite} title={`${t.writeNote} (N)`}>
              {t.note}
            </Action>
          </>
        )}
        {selection.text && (
          <Action onClick={() => void copy()} title={`${t.copy} (Ctrl+C)`}>
            {t.copy}
          </Action>
        )}
      </div>
      {!selection.place && <p className="px-2 pb-1 text-xs text-muted">{t[selection.whyNot ?? "fixedLayoutNoHighlight"]}</p>}
      {copyFailed && (
        <p role="alert" className="px-2 pb-1 text-xs text-error">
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
      <Swatches chosen={color} onPaint={onPaint} t={t} />
      {note && <NoteText text={note} />}
      <Buttons
        onWrite={onWrite}
        writeLabel={note ? t.editNote : t.writeNote}
        onDelete={onDelete}
        deleteLabel={t.deleteHighlight}
        question={note ? t.deleteWithNote : null}
        t={t}
      />
    </div>
  );
}

export function NoteMenu({ text, onWrite, onDelete, t }: { text: string; onWrite: () => void; onDelete: () => void; t: Messages }) {
  return (
    <div className="flex flex-col gap-2">
      <NoteText text={text} />
      <Buttons onWrite={onWrite} writeLabel={t.editNote} onDelete={onDelete} deleteLabel={t.deleteNote} question={t.deleteNoteSure} t={t} />
    </div>
  );
}

/** Plain text, whatever is written in it. */
function NoteText({ text }: { text: string }) {
  return <p className="max-h-40 overflow-y-auto px-2 wrap-anywhere whitespace-pre-wrap">{text}</p>;
}

interface ButtonsProps {
  onWrite: () => void;
  writeLabel: string;
  onDelete: () => void;
  deleteLabel: string;
  /** Asked before deleting something the user wrote. */
  question: string | null;
  t: Messages;
}

function Buttons({ onWrite, writeLabel, onDelete, deleteLabel, question, t }: ButtonsProps) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div role="group" aria-label={question ?? undefined} className="flex flex-col gap-2 px-2">
        <p>{question}</p>
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus className="btn btn-ghost btn-sm" onClick={() => setAsking(false)}>
            {t.cancel}
          </button>
          <button type="button" className="btn btn-error btn-sm" onClick={onDelete}>
            {t.delete}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      <Action onClick={onWrite} title={`${writeLabel} (N)`}>
        {writeLabel}
      </Action>
      <Action onClick={question ? () => setAsking(true) : onDelete}>{deleteLabel}</Action>
    </div>
  );
}

function Action({ onClick, title, children }: { onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button type="button" className="btn btn-ghost btn-sm font-normal" title={title} onClick={onClick}>
      {children}
    </button>
  );
}

/** The five colors. The number is the key of each, so the color is not the only sign. */
function Swatches({ chosen, onPaint, t }: { chosen: HighlightColor | null; onPaint: (color: HighlightColor) => void; t: Messages }) {
  return (
    <div role="group" aria-label={t.highlightColor} className="flex gap-1 p-1">
      {COLORS.map(({ color, name }, index) => (
        <button
          key={color}
          type="button"
          aria-label={t[name]}
          aria-pressed={chosen === null ? undefined : color === chosen}
          title={`${t[name]} (${index + 1})`}
          className="swatch"
          data-color={color}
          onClick={() => onPaint(color)}
        >
          <span aria-hidden="true">{index + 1}</span>
        </button>
      ))}
    </div>
  );
}
