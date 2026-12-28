// When the bars over the book show and hide. Only the rules: no React, no DOM and no
// clock of its own, so the tests bring theirs.

/** How long the bars stay without the mouse moving. */
export const IDLE_MS = 2_000;
/** How long a click in the middle waits for the second one, which selects a word. */
export const CLICK_MS = 250;
/** How near the mouse brings the bars, in pixels. */
export const TOP_EDGE = 70;
export const BOTTOM_EDGE = 60;

/** Why the bars cannot hide now. */
export type Hold =
  /** A menu, a popover or a list of options of the bars is open. */
  | "menu"
  /** The mouse is over a bar. */
  | "mouse"
  /** The keyboard focus is in a bar. */
  | "focus"
  /** An error or a warning is on the screen. */
  | "notice"
  /** Read aloud is open and paused. */
  | "voice";

export type BarEvent =
  /** The book just opened, or the reader is back from a screen over it. */
  | { type: "opened" }
  /** The user turned the page: click, wheel, key or scroll. */
  | { type: "turned" }
  /** From the corner of the area of the book, which is `height` tall. */
  | { type: "moved"; x: number; y: number; height: number }
  /** A click that found nothing else to do. */
  | { type: "clicked" }
  /** The second click of a double one. */
  | { type: "doubleClicked" }
  /** Tab, or Escape with nothing left to close. */
  | { type: "asked" }
  | { type: "held"; by: Hold }
  | { type: "released"; by: Hold };

export interface BarClock {
  /** Runs `action` after `ms`, and gives the way to give it up. */
  after(ms: number, action: () => void): () => void;
}

export interface Bars {
  visible(): boolean;
  send(event: BarEvent): void;
  /** Leaves no timer behind. */
  dispose(): void;
}

export function createBars(clock: BarClock, onChange: (visible: boolean) => void): Bars {
  const holds = new Set<Hold>();
  let shown = false;
  let stopIdle = () => {};
  let click: (() => void) | null = null;
  /** Where the mouse was: a move to the same place is the page moving under it. */
  let mouse: { x: number; y: number } | null = null;

  const set = (visible: boolean) => {
    if (visible === shown) return;
    shown = visible;
    onChange(visible);
  };
  const hide = () => {
    stopIdle();
    if (holds.size === 0) set(false);
  };
  const show = () => {
    stopIdle();
    set(true);
    if (holds.size === 0) stopIdle = clock.after(IDLE_MS, hide);
  };
  const forgetClick = () => {
    click?.();
    click = null;
  };

  const moved = ({ x, y, height }: { x: number; y: number; height: number }) => {
    if (mouse?.x === x && mouse.y === y) return;
    mouse = { x, y };
    if (shown || y <= TOP_EDGE || y >= height - BOTTOM_EDGE) show();
  };
  const clicked = () => {
    forgetClick();
    click = clock.after(CLICK_MS, () => {
      click = null;
      if (shown) hide();
      else show();
    });
  };

  const send = (event: BarEvent) => {
    switch (event.type) {
      case "opened":
      case "asked":
        return show();
      case "turned":
        // The focus goes back to the book, so a bar never hides with it inside.
        holds.delete("focus");
        return hide();
      case "moved":
        return moved(event);
      case "clicked":
        return clicked();
      case "doubleClicked":
        return forgetClick();
      case "held":
        holds.add(event.by);
        return show();
      case "released":
        if (holds.delete(event.by)) show();
    }
  };
  return {
    visible: () => shown,
    send,
    dispose: () => {
      stopIdle();
      forgetClick();
    },
  };
}
