import { type RefObject, useEffect, useRef, useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "../../components/ui/popover";
import type { Point } from "../../canvas/model";
import type { Highlight, HighlightColor, NotePlace } from "../../contracts";
import type { Messages } from "../../i18n";
import type { BookSelection, ShownAnnotation } from "../types";
import { CiteButton } from "../citation/CiteButton";
import { ExplainButton } from "../explain/ExplainButton";
import { hasWords } from "../translate/selected";
import { TranslateButton } from "../translate/TranslateButton";
import { savable } from "../vocabulary/savable";
import { SaveWordButton } from "../vocabulary/SaveWordButton";
import type { SaveWord } from "../vocabulary/useSaveWord";
import { COLORS, lastColor, rememberColor } from "./colors";
import { HighlightMenu, NoteMenu, SelectionMenu } from "./menus";
import { NoteForm } from "./NoteForm";
import type { Annotations } from "./useAnnotations";

/** What the menu is about: selected text, something already saved, or a new note at a place. */
export type MenuTarget =
  | { kind: "selection"; selection: BookSelection; rect: DOMRect }
  | ShownAnnotation
  | { kind: "here"; place: NotePlace; rect: DOMRect };

interface AnnotationMenuProps {
  target: MenuTarget;
  annotations: Annotations;
  /** `backToBook`: the user is done here, so the keyboard goes back to the book. */
  onClose: (backToBook: boolean) => void;
  /** The user started writing: losing the selection no longer closes the menu. */
  onWriting: () => void;
  onPull?: (highlight: Highlight, at?: Point) => void;
  /** Asks the AI to explain the selected text. */
  onExplain?: () => void;
  /** Opens the window that cites the selected text. */
  onCite?: (selection: BookSelection) => void;
  /** Opens the balloon with the translation of the selected text. */
  onTranslate?: (selection: BookSelection) => void;
  /** Keeps a selected word to study. */
  saveWord?: SaveWord;
  /** Gets the menu, for the balloon to keep clear of it. */
  box?: RefObject<HTMLDivElement | null>;
  /** The balloon with the translation, open with the menu: using it does not close the menu. */
  balloon?: RefObject<HTMLElement | null>;
  t: Messages;
}

/** The menu over the book. Give it a `key` per target, so each one starts fresh. */
export function AnnotationMenu({ target, annotations, onClose, onWriting, onPull, onExplain, onCite, onTranslate, saveWord, box, balloon, t }: AnnotationMenuProps) {
  const anchor = useRef({ getBoundingClientRect: () => target.rect });
  const own = useRef<HTMLDivElement>(null);
  const content = box ?? own;
  const [writing, setWriting] = useState(target.kind === "here");
  // A note half written is not lost by a click outside.
  const changed = useRef(false);

  const highlight = target.kind === "highlight" ? annotations.highlights.find(({ id }) => id === target.id) : undefined;
  const note = target.kind === "note" ? annotations.notes.find(({ id }) => id === target.id) : undefined;
  const place = target.kind === "selection" ? target.selection.place : null;

  const closeIf = async (saving: Promise<boolean>) => {
    if (await saving) onClose(true);
  };
  const write = () => {
    setWriting(true);
    onWriting();
  };
  const paint = (color: HighlightColor) => {
    rememberColor(color);
    if (place) void closeIf(annotations.highlight(place, color, null));
    else if (highlight) void annotations.setColor(highlight.id, color);
  };
  const pull = async (at?: Point) => {
    const added = place && (await annotations.add(place, lastColor()));
    if (!added) return;
    onPull?.(added, at);
    onClose(true);
  };
  const saveNote = (text: string): Promise<boolean> => {
    if (place) return annotations.highlight(place, lastColor(), text);
    if (highlight) return annotations.setHighlightNote(highlight.id, text);
    if (note) return annotations.editNote(note.id, text);
    return target.kind === "here" ? annotations.addNote(target.place, text) : Promise.resolve(false);
  };

  // The selection stays in the book: the AI reads it.
  const ask = () => {
    onClose(false);
    onExplain?.();
  };
  const explain = onExplain && <ExplainButton onClick={ask} t={t} />;

  const cite = onCite && target.kind === "selection" && (
    <CiteButton
      onClick={() => {
        onClose(false);
        onCite(target.selection);
      }}
      t={t}
    />
  );

  const translate = onTranslate && target.kind === "selection" && hasWords(target.selection.text) && (
    <TranslateButton
      onClick={() => {
        onClose(false);
        onTranslate(target.selection);
      }}
      t={t}
    />
  );
  const word = target.kind === "selection" ? savable(target.selection) : null;
  const save = saveWord && word && <SaveWordButton word={word} saveWord={saveWord} t={t} />;

  const paints = place !== null || highlight !== undefined;
  useMenuKeys(!writing, content, (key) => {
    const chosen = COLORS[Number(key) - 1];
    if (chosen && paints) paint(chosen.color);
    else if (key === "n" && (paints || note)) write();
    else return false;
    return true;
  });
  const leave = () => {
    if (!changed.current) onClose(false);
  };
  /** In the balloon, or in the notice it opens. */
  const isInBalloon = (at: EventTarget | null) => balloon?.current?.contains(at as Node) || (at instanceof Element && at.closest("[role=alertdialog]") !== null);
  const latestLeave = useRef(leave);
  latestLeave.current = leave;
  useEffect(() => {
    // The book may be in a frame: a click there only takes the focus from the window.
    // A selection has its own end, and the focus may be in the book already.
    if (target.kind === "selection" && !writing) return;
    const left = () => latestLeave.current();
    // The book moves away under the menu.
    const scrolled = (event: Event) => {
      if (!content.current?.contains(event.target as Node) && !balloon?.current?.contains(event.target as Node)) left();
    };
    window.addEventListener("blur", left);
    window.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("blur", left);
      window.removeEventListener("scroll", scrolled, true);
    };
  }, [target.kind, writing, content, balloon]);

  // Deleted, or not listed yet.
  if ((target.kind === "highlight" && !highlight) || (target.kind === "note" && !note)) return null;
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        ref={content}
        aria-label={target.kind === "selection" ? t.highlightMenu : highlight ? t.highlight : t.note}
        side="bottom"
        sideOffset={8}
        collisionPadding={8}
        className="max-w-[36rem] p-1.5"
        // The selection stays in the book, ready for Ctrl+C or to be extended.
        onOpenAutoFocus={(event) => target.kind === "selection" && event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          onClose(true);
        }}
        onInteractOutside={({ target }) => !isInBalloon(target) && leave()}
      >
        {writing ? (
          <NoteForm
            text={highlight?.note ?? note?.body ?? ""}
            canBeEmpty={Boolean(highlight?.note)}
            onChanged={() => (changed.current = true)}
            onSave={(text) => closeIf(saveNote(text))}
            onCancel={() => onClose(true)}
            t={t}
          />
        ) : target.kind === "selection" ? (
          <SelectionMenu selection={target.selection} onPaint={paint} onWrite={write} onPull={onPull && ((at) => void pull(at))} onDone={() => onClose(true)} translate={translate} extra={<>{save}{cite}{explain}</>} t={t} />
        ) : highlight ? (
          <HighlightMenu
            highlight={highlight}
            onPaint={paint}
            onWrite={write}
            onDelete={() => void closeIf(annotations.removeHighlight(highlight.id))}
            t={t}
          />
        ) : (
          note && <NoteMenu text={note.body} onWrite={write} onDelete={() => void closeIf(annotations.removeNote(note.id))} t={t} />
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The menu's keys work with the focus still in the book; Tab goes into the menu. */
function useMenuKeys(on: boolean, content: { current: HTMLElement | null }, onKey: (key: string) => boolean) {
  const latest = useRef(onKey);
  latest.current = onKey;
  useEffect(() => {
    if (!on) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [role=alertdialog]")) return;
      const inside = content.current?.contains(document.activeElement);
      if (event.key === "Tab" && !inside) content.current?.querySelector("button")?.focus();
      else if (!latest.current(event.key.toLowerCase())) return;
      event.preventDefault();
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, [on, content]);
}
