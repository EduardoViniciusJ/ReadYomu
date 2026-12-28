// When the bars over the book show and hide. Only the rules: no React, no DOM and no
// clock of its own, so the tests bring theirs.

/** How long the bars stay without the mouse moving. */
export const IDLE_MS = 2_000;
/** How long a click in the middle waits for the second one, which selects a word. */
export const CLICK_MS = 250;
/** How long after something closed a click is still the one that closed it. */
export const DISMISS_MS = 400;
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
  /** A dialog covers the reader. */
  | "dialog"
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
  /** A menu or a note over the book closed: a click on the book does that. */
  | { type: "dismissed" }
  /** The user is marking an area of the page, and the bars would be in the way. */
  | { type: "aside"; on: boolean }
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
  /** The click that closed something may still come. */
  let closing: (() => void) | null = null;
  let aside = false;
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
    set(!aside);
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
  const dismissed = () => {
    closing?.();
    closing = clock.after(DISMISS_MS, () => {
      closing = null;
    });
  };
  const clicked = () => {
    forgetClick();
    if (closing) return;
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
      case "dismissed":
        return dismissed();
      case "aside":
        aside = event.on;
        return show();
      case "held":
        holds.add(event.by);
        return show();
      case "released":
        if (event.by === "menu" && holds.has("menu")) dismissed();
        if (holds.delete(event.by)) show();
    }
  };
  return {
    visible: () => shown,
    send,
    dispose: () => {
      stopIdle();
      forgetClick();
      closing?.();
    },
  };
}
