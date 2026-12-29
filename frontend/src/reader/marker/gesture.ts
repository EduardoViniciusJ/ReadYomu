/** A press shorter than this, in pixels, is a click: a double click selects a word too. */
const DRAG = 4;

/** The keys that, with Shift, stretch a selection. */
const MOVING = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

interface Point {
  clientX: number;
  clientY: number;
  shiftKey?: boolean;
}

/**
 * Whether the text selected now is one the marker mode may paint: dragged over, or
 * picked with Shift and the key already released. A click or select all is not.
 */
export function createGesture() {
  let start: Point | null = null;
  let shifted = false;
  let markable = false;
  /** Says whether the current gesture is still the last one: the same function until another starts. */
  let latest = stamp();
  function stamp() {
    const own: () => boolean = () => latest === own;
    return own;
  }
  return {
    down(point: Point) {
      start = point;
      markable = false;
      latest = stamp();
    },
    /** No point when the press ended where nobody saw it, such as another window. */
    up(point?: Point) {
      if (!start) return;
      shifted = Boolean(point?.shiftKey);
      markable = !shifted && point !== undefined && Math.hypot(point.clientX - start.clientX, point.clientY - start.clientY) >= DRAG;
      start = null;
    },
    keyUp({ key, shiftKey, ctrlKey }: { key: string; shiftKey: boolean; ctrlKey: boolean }) {
      if (shiftKey && MOVING.has(key)) {
        shifted = true;
        markable = false;
        latest = stamp();
      } else if (key === "Shift") {
        markable = shifted;
        shifted = false;
      } else if (ctrlKey) markable = false;
    },
    markable: () => start === null && markable,
    unchanged: () => latest,
  };
}
