import { useSyncExternalStore } from "react";
import type { HighlightColor } from "../../contracts";
import type { MessageKey } from "../../i18n";

/** In the order of the menu: the keys 1 to 5. The colors themselves are in styles.css. */
export const COLORS: { color: HighlightColor; name: MessageKey }[] = [
  { color: "yellow", name: "colorYellow" },
  { color: "green", name: "colorGreen" },
  { color: "blue", name: "colorBlue" },
  { color: "pink", name: "colorPink" },
  { color: "orange", name: "colorOrange" },
];

/** The last one used: the color of a highlight made through a note or by the marker. */
let last: HighlightColor = "yellow";
let save: (color: HighlightColor) => unknown = () => {};
/** The saves on the way, one after the other; null when there is none. */
let saving: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const lastColor = () => last;

function change(color: HighlightColor) {
  last = color;
  for (const listener of listeners) listener();
}

/**
 * Takes the saved color, unless a newer one is still being saved. `onChange` saves
 * the next ones.
 */
export function bindColor(saved: HighlightColor, onChange: (color: HighlightColor) => unknown) {
  save = onChange;
  if (!saving) change(saved);
}

/** Two saves at once could reach the disk out of order. */
function queue(color: HighlightColor) {
  const sent = saving ? saving.then(() => save(color)) : Promise.resolve(save(color));
  const done: Promise<void> = sent
    .then(
      () => {},
      () => {},
    )
    .then(() => {
      if (saving === done) saving = null;
    });
  saving = done;
}

export const rememberColor = (color: HighlightColor) => {
  if (color === last) return;
  change(color);
  queue(color);
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The last color, for what shows it on screen. */
export const useLastColor = () => useSyncExternalStore(subscribe, lastColor);
