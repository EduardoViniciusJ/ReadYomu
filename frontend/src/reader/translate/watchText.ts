import { typing } from "../useShortcuts";
import { holds, type PlacedText } from "./textAt";

/** How long the mouse rests on a text before it is translated. */
export const REST_MS = 300;

/** Who shows the balloon. */
export interface TextWatcher {
  /** Off, or something else is over the book: nothing is looked for. */
  isOn(): boolean;
  /** The balloon has all of the text told, and not only its word. */
  isWhole(): boolean;
  /** The mouse rests on a text. */
  rest(text: PlacedText): void;
  /** It left the text told last. */
  out(): void;
  /** It came back to it. */
  stay(): void;
  close(): void;
}

interface Options {
  watcher: () => TextWatcher | undefined;
  find: (doc: Document, point: { x: number; y: number }, paragraph: boolean) => PlacedText | null;
  /** The book tells where a paragraph ends. */
  paragraphs: boolean;
  /** What holds the text, when the page has other things too. */
  inside?: string;
}

const CONTROLS = "a[href], button, input, select, textarea";
const PASSIVE = { passive: true };

/** Tells which text of the book the mouse is on. The page itself runs nothing. */
export function watchText({ watcher, find, paragraphs, inside }: Options) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the mouse is. */
  let mouse: { doc: Document; x: number; y: number } | null = null;
  /** What was told last, where all of it and its word are, and whether the mouse is still on it. Settled, only leaving it brings another; `closedWhole` is how the balloon was when Escape took it away. */
  let told: { isSettled: boolean; whole: DOMRect[]; word: DOMRect[]; isOver: boolean; closedWhole?: boolean } | null = null;
  /** Ctrl alone is held: with another key, or the wheel, it is a shortcut. */
  let ctrlHeld = false;

  const look = () => {
    if (!mouse || !watcher()?.isOn()) return;
    const isParagraph = ctrlHeld && paragraphs;
    const text = find(mouse.doc, mouse, isParagraph);
    if (!text) return;
    told = { isSettled: isParagraph, whole: boxesOf(text.range), word: boxesOf(text.spot), isOver: true };
    watcher()?.rest(text);
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(look, REST_MS);
  };
  const close = () => {
    clearTimeout(timer);
    ctrlHeld = false;
    // Also what a button opened, which was not told from here.
    watcher()?.close();
    told = null;
  };
  const leave = () => {
    clearTimeout(timer);
    mouse = null;
    if (told?.isOver) watcher()?.out();
    if (told) told = { ...told, isOver: false, isSettled: false, closedWhole: undefined };
  };

  /** Tells when the mouse leaves the text of the balloon, or comes back. */
  const follow = (x: number, y: number) => {
    if (!told) return;
    // The dictionary of a word goes away with it; the translation of a sentence stays over all of it.
    const boxes = (told.closedWhole ?? watcher()?.isWhole()) ? told.whole : told.word;
    const isOver = boxes.some((box) => holds(box, x, y));
    if (isOver === told.isOver) return;
    if (isOver) {
      told.isOver = true;
      watcher()?.stay();
    } else leave();
  };
  const onMove = (doc: Document, event: Event) => {
    const { clientX: x, clientY: y, buttons, ctrlKey, pointerType, target } = event as PointerEvent;
    if (pointerType === "touch") return;
    clearTimeout(timer);
    mouse = null;
    ctrlHeld &&= ctrlKey;
    follow(x, y);
    // The target comes from the frame's realm, so `instanceof Element` would be false.
    const element = target as Element | null;
    const onText = !element?.closest?.(CONTROLS) && (!inside || element?.closest?.(inside));
    if (!onText || buttons !== 0 || isSelecting(doc)) return;
    mouse = { doc, x, y };
    // Moving over a paragraph does not change it for a sentence of it.
    if (!(told?.isOver && told.isSettled)) wait();
  };
  const onKey = (event: KeyboardEvent) => {
    // The balloon has a list of its own.
    if (typing(event.target)) return;
    // The balloon closes itself, and nobody else takes the key.
    if (event.key === "Escape") {
      clearTimeout(timer);
      if (told?.isOver) told = { ...told, isSettled: true, closedWhole: watcher()?.isWhole() };
      else told = null;
      return;
    }
    if (event.key !== "Control") return close();
    if (event.repeat || !mouse || !paragraphs) return;
    ctrlHeld = true;
    wait();
  };
  // The pages pass their keys on to the app (protect.ts).
  window.addEventListener("keydown", onKey, true);

  return {
    /** Another page of the book, or the element with all of them. */
    add(page: Document | HTMLElement) {
      const doc = page.ownerDocument ?? (page as Document);
      page.addEventListener("pointermove", (event) => onMove(doc, event), PASSIVE);
      // With the mouse still, what was over it went away.
      page.addEventListener("mouseover", (event) => follow((event as MouseEvent).clientX, (event as MouseEvent).clientY), PASSIVE);
      page.addEventListener("mouseout", (event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        if (!next || !page.contains(next)) leave();
      });
      for (const name of ["mousedown", "wheel", "scroll"]) page.addEventListener(name, close, PASSIVE);
    },
    /** The book moved under the mouse. */
    moved() {
      close();
      mouse = null;
    },
    stop() {
      close();
      window.removeEventListener("keydown", onKey, true);
    },
  };
}

const boxesOf = (range: Range) => Array.from(range.getClientRects?.() ?? []);

const isSelecting = (doc: Document) => doc.getSelection()?.isCollapsed === false;
