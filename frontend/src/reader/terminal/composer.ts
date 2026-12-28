import type { IBufferLine, Terminal } from "@xterm/xterm";

/** The input of Claude Code on the screen of its terminal. */
export interface Composer {
  /** What the user wrote there; a hint of the program does not count. */
  text: string;
  /** Column of the cursor, counted after the mark. */
  cursor: number;
}

/** Quiet time that tells a program at rest from one at work, which redraws its screen all the time. */
export const QUIET_MS = 1200;

/** The input where the cursor is; null when the screen shows anything else, such as a question. */
export function readComposer(term: Terminal): Composer | null {
  // Without it a paste comes as keys, and one of them could be an answer.
  if (!term.modes.bracketedPasteMode) return null;
  const buffer = term.buffer.active;
  const row = buffer.baseY + buffer.cursorY;
  const line = buffer.getLine(row);
  if (!line || !INPUT.test(line.translateToString())) return null;
  // One line between two borders: a draft with more lines is not read.
  if (!isBorder(buffer.getLine(row - 1)) || !isBorder(buffer.getLine(row + 1))) return null;
  return { text: written(line), cursor: buffer.cursorX - MARK_CELLS };
}

/** Whether a request may be typed: an empty input, on a screen at rest. */
export function isFree(composer: Composer | null, quietMs: number): boolean {
  return composer !== null && composer.text === "" && composer.cursor === 0 && quietMs >= QUIET_MS;
}

/** Fewer columns than this were never tried, and the borders would be hard to tell. */
export const MIN_COLS = 18;

/**
 * Whether the input has exactly this text, with the cursor at its end. Where it does not fit, the
 * program breaks it in full lines. A line that is not full is a break the user made.
 */
export function hasEcho(term: Terminal, request: string): boolean {
  if (!term.modes.bracketedPasteMode) return false;
  const width = term.cols - MARK_CELLS - MARGIN_CELLS;
  const lines = Math.ceil(request.length / width);
  const buffer = term.buffer.active;
  const last = buffer.baseY + buffer.cursorY;
  const first = last - lines + 1;
  if (!isBorder(buffer.getLine(first - 1)) || !isBorder(buffer.getLine(last + 1))) return false;
  for (let at = 0; at < lines; at++) {
    const line = buffer.getLine(first + at);
    const mark = at === 0 ? INPUT : INDENT;
    if (!line || !mark.test(line.translateToString())) return false;
    if (written(line) !== request.slice(at * width, (at + 1) * width)) return false;
  }
  return buffer.cursorX === MARK_CELLS + request.length - (lines - 1) * width;
}

/** Whether only the shell of the app is there, at rest, with an empty line: the program was closed. */
export function isAtShell(term: Terminal, quietMs: number): boolean {
  const buffer = term.buffer.active;
  const line = buffer.getLine(buffer.baseY + buffer.cursorY)?.translateToString(true).trimEnd();
  return line === SHELL && buffer.cursorX === SHELL.length + 1 && quietMs >= QUIET_MS;
}

/** The prompt of backend/src/pty/shell.rs. */
const SHELL = "ReadYomu \u203a";
const INPUT = /^\u276f[ \u00a0]/;
/** The lines after the first one. */
const INDENT = /^ {2}/;
const MARK_CELLS = 2;
/** The program leaves these empty at the end of each line. */
const MARGIN_CELLS = 2;

const isBorder = (line: IBufferLine | undefined) => line !== undefined && /^\u2500{10}/.test(line.translateToString(true));

/** The line after the mark, without what is dim: the hints. */
function written(line: IBufferLine): string {
  let text = "";
  for (let at = MARK_CELLS; at < line.length; at++) {
    const cell = line.getCell(at);
    // The second half of a wide character has no cell of its own.
    if (cell?.getWidth()) text += cell.isDim() ? " " : cell.getChars() || " ";
  }
  return text.trimEnd();
}
