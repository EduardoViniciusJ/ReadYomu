import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Point } from "../../canvas/model";
import type { BookFormat, Highlight, NotePlace } from "../../contracts";
import type { Messages } from "../../i18n";
import { placeKey } from "../samePlace";
import type { SaveWord } from "../vocabulary/useSaveWord";
import type { BookPlace, BookSelection, BookViewControls, ShownAnnotation } from "../types";
import { AnnotationMenu, type MenuTarget } from "./AnnotationMenu";
import type { Annotations } from "./useAnnotations";

interface Options {
  annotations: Annotations;
  controls: RefObject<BookViewControls | null>;
  format: BookFormat;
  /** Puts a passage on the canvas, at a point of the window or in the middle. */
  onPull?: (highlight: Highlight, at?: Point) => void;
  onExplain?: () => void;
  onCite?: (selection: BookSelection) => void;
  onTranslate?: (selection: BookSelection) => void;
  /** Its translation shows without the button. */
  translatesItself?: (selection: BookSelection) => boolean;
  /** The menu, and the balloon that opens with it. */
  box?: RefObject<HTMLDivElement | null>;
  balloon?: RefObject<HTMLElement | null>;
  saveWord?: SaveWord;
  t: Messages;
}

interface OpenMenu {
  target: MenuTarget;
  /** One per target, so the menu starts fresh. */
  turn: number;
  writing: boolean;
}

const opening = (current: OpenMenu | null, target: MenuTarget): OpenMenu => ({
  target,
  turn: (current?.turn ?? 0) + 1,
  writing: target.kind === "here",
});

/** Which annotation menu is open over the book, and what opens it. */
export function useAnnotationMenu({ annotations, controls, format, onPull, onExplain, onCite, onTranslate, translatesItself, box, balloon, saveWord, t }: Options) {
  const [open, setOpen] = useState<OpenMenu | null>(null);
  const show = useCallback((target: MenuTarget) => setOpen((current) => opening(current, target)), []);

  /** The text the AI was asked about. The panel opens and the book is laid out again: it tells the same selection. */
  const asked = useRef<string | null>(null);
  const explain = onExplain && (() => {
    if (open?.target.kind === "selection") asked.current = textOf(open.target.selection);
    onExplain();
  });

  // A press in the book may select the same text again. In the panel, it may only change its width.
  useEffect(() => {
    const pressed = ({ target }: PointerEvent) => {
      if (!(target instanceof Element && target.closest("#reader-panel"))) asked.current = null;
    };
    window.addEventListener("pointerdown", pressed, true);
    return () => window.removeEventListener("pointerdown", pressed, true);
  }, []);

  const onSelection = useCallback(
    (selection: BookSelection | null) => {
      if (selection && asked.current === textOf(selection)) return;
      asked.current = null;
      setOpen((current) => {
        // Whoever is writing a note keeps it open.
        if (current?.writing) return current;
        if (selection) return opening(current, { kind: "selection", selection, rect: selection.rect });
        return current?.target.kind === "selection" ? null : current;
      });
    },
    [],
  );
  const onAnnotation = useCallback(
    (annotation: ShownAnnotation) => setOpen((current) => (current?.writing ? current : opening(current, annotation))),
    [],
  );
  const onWriting = useCallback(() => setOpen((current) => current && { ...current, writing: true }), []);
  const onClose = useCallback(
    (backToBook: boolean) => {
      setOpen(null);
      if (!backToBook) return;
      controls.current?.clearSelection();
      controls.current?.focus();
    },
    [controls],
  );

  /** A note at the place on screen; `over` is the book, to put the form near its top. */
  const writeHere = (over: HTMLElement | null) => {
    const place = controls.current?.place();
    if (!place || !over || open?.writing) return;
    const { left, top, width } = over.getBoundingClientRect();
    show({ kind: "here", place: notePlace(format, place), rect: new DOMRect(left + width / 2, top + 8, 0, 0) });
  };
  /** Each call goes to the next highlight on screen. */
  const showNext = () => {
    if (open?.writing) return;
    const next = controls.current?.nextHighlight(open?.target.kind === "highlight" ? open.target.id : null);
    if (next) show(next);
  };

  const selected = open?.target.kind === "selection" ? open.target.selection : null;
  const menu = open && (
    <AnnotationMenu key={open.turn} target={open.target} annotations={annotations} onClose={onClose} onWriting={onWriting} onPull={onPull} onExplain={explain} onCite={onCite} onTranslate={selected && translatesItself?.(selected) ? undefined : onTranslate} saveWord={saveWord} box={box} balloon={balloon} t={t} />
  );
  /** Takes the menu away, unless a note is being written in it. */
  const dismiss = () => setOpen((current) => (current?.writing ? current : null));
  return { menu, selected, writing: Boolean(open?.writing), onSelection, onAnnotation, writeHere, showNext, dismiss };
}

const textOf = ({ place, text }: BookSelection) => (place ? placeKey(place) : text);

export function notePlace(format: BookFormat, { cfi, segment, offset, x }: BookPlace): NotePlace {
  const across = x === undefined ? {} : { x: x / 1000 };
  const anchor = format === "pdf" ? { page: segment, y: offset / 1000, ...across } : { cfi };
  return { segment, offset, anchor };
}
