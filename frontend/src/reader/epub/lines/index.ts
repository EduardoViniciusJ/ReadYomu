// The colors of the lines, by the mode the user chose. Each mode is a file of its own, which
// knows nothing of the others.
import type { LineMode, ReadingSettings } from "../../../contracts";
import type { PageColors } from "../pageColors";
import { gradient } from "./gradient";
import { clearWords, type LinePainter, paintWords } from "./page";
import { threeColors } from "./threeColors";

const PAINTERS: Partial<Record<LineMode, LinePainter>> = { gradient, three: threeColors };

/** Paints what is on screen in the chosen mode; turned off, only takes the colors away. */
export function paintLines(visible: Range, mode: LineMode, highlighted: Range[] = []) {
  clearLines(visible.startContainer.ownerDocument as Document);
  const painter = PAINTERS[mode];
  if (painter) paintWords(visible, painter, highlighted);
}

export function clearLines(doc: Document) {
  for (const { names } of Object.values(PAINTERS)) clearWords(doc, names);
}

/** The colors, for the style sheet of the book. */
export function lineStyle(settings: ReadingSettings, page: PageColors): string {
  const painter = PAINTERS[settings.lineMode];
  if (!painter) return "";
  const colors = painter.colors(page, settings);
  return painter.names.map((name, step) => `::highlight(${name}) { color: ${colors[step]}; }`).join("\n");
}
