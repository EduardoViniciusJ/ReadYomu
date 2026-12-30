// Every shortcut of the app, in one place: the handlers match against this table and
// the shortcuts screen is built from it, so the screen cannot list a key that does nothing.
import type { MessageKey } from "./i18n";
import { COLORS } from "./reader/annotations/colors";

export interface Shortcut {
  label: MessageKey;
  /** `event.key` values, in lower case. */
  keys: string[];
  /** Ctrl, or Command on a Mac. */
  ctrl?: boolean;
  /** Shift too. Without it, Shift is not looked at. */
  shift?: boolean;
  /** Alt too. Without it, whoever listens decides about Alt. */
  alt?: boolean;
  /** How the screen writes it. */
  shown: string;
}

export function pressed(shortcut: Shortcut, event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean; altKey?: boolean }): boolean {
  if ((shortcut.shift && !event.shiftKey) || (shortcut.alt && !event.altKey)) return false;
  return (event.ctrlKey || event.metaKey) === Boolean(shortcut.ctrl) && shortcut.keys.includes(event.key.toLowerCase());
}

export const GENERAL_KEYS = {
  palette: { label: "keyPalette", keys: ["k"], ctrl: true, shown: "Ctrl + K" },
  // Some keyboards only give "/" with Shift, which may arrive as "?".
  shortcuts: { label: "keyShortcuts", keys: ["/", "?"], ctrl: true, shown: "Ctrl + /" },
} satisfies Record<string, Shortcut>;

export const LIBRARY_KEYS = {
  // With Shift too, as it was before.
  search: { label: "search", keys: ["f"], ctrl: true, shown: "Ctrl + F" },
  settings: { label: "keySettings", keys: [","], ctrl: true, shown: "Ctrl + ," },
} satisfies Record<string, Shortcut>;

/** The names are the actions of `useShortcuts`. */
export const READER_KEYS = {
  left: { label: "keyLeft", keys: ["arrowleft"], shown: "←" },
  right: { label: "keyRight", keys: ["arrowright"], shown: "→" },
  back: { label: "placeBack", keys: ["arrowleft"], alt: true, shown: "Alt + ←" },
  forward: { label: "placeForward", keys: ["arrowright"], alt: true, shown: "Alt + →" },
  search: { label: "keySearch", keys: ["f"], ctrl: true, shown: "Ctrl + F" },
  goTo: { label: "keyGoTo", keys: ["g"], ctrl: true, shown: "Ctrl + G" },
  bookmark: { label: "keyBookmark", keys: ["d"], ctrl: true, shown: "Ctrl + D" },
  note: { label: "keyNote", keys: ["m"], ctrl: true, shown: "Ctrl + M" },
  marker: { label: "keyMarker", keys: ["m"], shown: "M" },
  translate: { label: "keyTranslateHover", keys: ["t"], shown: "T" },
  nextHighlight: { label: "keyNextHighlight", keys: ["h"], ctrl: true, shown: "Ctrl + H" },
  prevBookHighlight: { label: "keyPrevBookHighlight", keys: ["["], shown: "[" },
  nextBookHighlight: { label: "keyNextBookHighlight", keys: ["]"], shown: "]" },
  switchSide: { label: "keySwitchSide", keys: ["f6"], shown: "F6" },
  fullScreen: { label: "keyFullScreen", keys: ["f11"], shown: "F11" },
  escape: { label: "keyEscape", keys: ["escape"], shown: "Esc" },
} satisfies Record<string, Shortcut>;

export const PDF_KEYS = {
  zoomIn: { label: "keyZoomIn", keys: ["+", "="], ctrl: true, shown: "Ctrl + +" },
  zoomOut: { label: "keyZoomOut", keys: ["-"], ctrl: true, shown: "Ctrl + −" },
  zoomReset: { label: "keyZoomReset", keys: ["0"], ctrl: true, shown: "Ctrl + 0" },
} satisfies Record<string, Shortcut>;

export const NOTE_KEYS = {
  save: { label: "keySaveNote", keys: ["enter"], ctrl: true, shown: "Ctrl + Enter" },
} satisfies Record<string, Shortcut>;

/** With the focus on the board. */
export const CANVAS_KEYS = {
  undo: { label: "undo", keys: ["z"], ctrl: true, shown: "Ctrl + Z" },
  redo: { label: "redo", keys: ["z"], ctrl: true, shift: true, shown: "Ctrl + Shift + Z" },
  remove: { label: "delete", keys: ["delete", "backspace"], shown: "Delete" },
  select: { label: "toolSelect", keys: ["v"], shown: "V" },
  pen: { label: "toolPen", keys: ["p"], shown: "P" },
  marker: { label: "toolMarker", keys: ["m"], shown: "M" },
  eraser: { label: "toolEraser", keys: ["e"], shown: "E" },
} satisfies Record<string, Shortcut>;

/** Reading one word at a time. */
export const SPEED_KEYS = {
  play: { label: "keySpeedPlay", keys: [" "], shown: "Space" },
  back: { label: "keySpeedBack", keys: ["arrowleft"], shown: "←" },
  faster: { label: "speedReadingFaster", keys: ["arrowup"], shown: "↑" },
  slower: { label: "speedReadingSlower", keys: ["arrowdown"], shown: "↓" },
  exit: { label: "keySpeedExit", keys: ["escape"], shown: "Esc" },
} satisfies Record<string, Shortcut>;

/** The other way to write `redo`, which the screen does not list. */
export const REDO_WITH_Y: Shortcut = { label: "redo", keys: ["y"], ctrl: true, shown: "Ctrl + Y" };

/** A line of the screen; these two have no single key to match. */
export type ShownShortcut = Pick<Shortcut, "label" | "shown">;

/** The board hears the paste itself, not the keys. */
const PASTE_IMAGE: ShownShortcut = { label: "keyPasteImage", shown: "Ctrl + V" };
/** Handled by the wheel, the highlight menu and the terminal, not through `pressed`. */
/** Held alone, over the text (watchText.ts). */
const PARAGRAPH: ShownShortcut = { label: "keyTranslateParagraph", shown: "Ctrl" };
const WHEEL: ShownShortcut = { label: "keyWheel", shown: "Ctrl + ⇅" };
const HIGHLIGHT_MENU: ShownShortcut[] = [
  { label: "keyColor", shown: `1–${COLORS.length}` },
  { label: "keyWriteNote", shown: "N" },
  { label: "keyIntoMenu", shown: "Tab" },
];
const TERMINAL: ShownShortcut[] = [
  { label: "keyCopy", shown: "Ctrl + C" },
  { label: "keyPaste", shown: "Ctrl + V" },
];

export const SHORTCUT_GROUPS: { title: MessageKey; items: ShownShortcut[] }[] = [
  { title: "keysGeneral", items: Object.values(GENERAL_KEYS) },
  { title: "keysLibrary", items: Object.values(LIBRARY_KEYS) },
  { title: "keysReader", items: [...Object.values(READER_KEYS), PARAGRAPH, WHEEL] },
  { title: "speedReading", items: Object.values(SPEED_KEYS) },
  { title: "keysPdf", items: Object.values(PDF_KEYS) },
  { title: "keysHighlight", items: HIGHLIGHT_MENU },
  { title: "keysNote", items: Object.values(NOTE_KEYS) },
  { title: "canvas", items: [...Object.values(CANVAS_KEYS), PASTE_IMAGE] },
  { title: "keysTerminal", items: TERMINAL },
];
