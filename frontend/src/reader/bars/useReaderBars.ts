import { useCallback, useEffect, useMemo, useRef } from "react";
import { useDialogOpen } from "../../components/ui/dialog";
import { type BarClock, type BarEvent, type Bars, createBars, type Hold } from "./barRules";

const CLOCK: BarClock = {
  after: (ms, action) => {
    const timer = setTimeout(action, ms);
    return () => clearTimeout(timer);
  },
};
/** What a bar is, wherever it is in the reader: its element has this attribute. */
const BAR = "[data-bar]";
/** The keys that scroll the book without going through the reader's shortcuts. */
const SCROLL_KEYS = ["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "];

interface Options {
  /** The bars take their own space and never hide. */
  fixed: boolean;
  /** Something on the screen has to be read, or the book is not there yet. */
  notice: boolean;
  /** Read aloud is open and waits for the user. */
  voice: boolean;
  /** The user is marking an area of the page. */
  aside: boolean;
  focusBook: () => void;
}

const barOf = (target: EventTarget | null) => (target instanceof Element ? target.closest(BAR) : null);

/**
 * The bars over the book. Whether they show is an attribute of the reader's area, which
 * styles follow: they come and go without drawing the reader again.
 */
export function useReaderBars({ fixed, notice, voice, aside, focusBook }: Options) {
  const area = useRef<HTMLDivElement>(null);
  const bars = useRef<Bars | null>(null);
  const latest = useRef({ fixed, focusBook });
  latest.current = { fixed, focusBook };
  const send = useCallback((event: BarEvent) => bars.current?.send(event), []);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    bars.current = createBars(CLOCK, (visible) => element.toggleAttribute("data-bars-hidden", !visible));
    const stopListening = listen(element, send);
    return () => {
      stopListening();
      bars.current?.dispose();
      bars.current = null;
    };
  }, [send]);

  useHold("dialog", useDialogOpen(), send);
  useHold("notice", notice, send);
  useHold("voice", voice, send);
  // Back over the book, they show for a moment.
  useEffect(() => {
    if (!fixed) send({ type: "opened" });
  }, [fixed, send]);
  useEffect(() => {
    if (!aside) return;
    send({ type: "aside", on: true });
    return () => send({ type: "aside", on: false });
  }, [aside, send]);

  return useMemo(
    () => ({
      area,
      send,
      /** The user turned the page. The keyboard does not stay in a bar that hid. */
      turned: () => {
        send({ type: "turned" });
        if (!latest.current.fixed && !bars.current?.visible() && barOf(document.activeElement)) latest.current.focusBook();
      },
      /** Where the mouse is in the window: the frame of a book keeps its events. */
      pointer: (clientX: number, clientY: number) => send(movedTo(area.current, clientX, clientY)),
    }),
    [send],
  );
}

function useHold(by: Hold, held: boolean, send: (event: BarEvent) => void) {
  useEffect(() => {
    if (!held) return;
    send({ type: "held", by });
    return () => send({ type: "released", by });
  }, [by, held, send]);
}

function movedTo(area: HTMLElement | null, clientX: number, clientY: number): BarEvent {
  const { left, top, height } = area?.getBoundingClientRect() ?? new DOMRect();
  return { type: "moved", x: clientX - left, y: clientY - top, height };
}

/** The mouse, the focus and the menus of the bars; listening here, a new button needs nothing. */
function listen(area: HTMLElement, send: (event: BarEvent) => void) {
  const stop = new AbortController();
  const { signal } = stop;
  const hold = (by: Hold, held: boolean) => send({ type: held ? "held" : "released", by });

  area.addEventListener("pointermove", ({ clientX, clientY }) => send(movedTo(area, clientX, clientY)), { signal });
  area.addEventListener("pointerover", ({ target }) => hold("mouse", barOf(target) !== null), { signal });
  area.addEventListener("pointerleave", () => hold("mouse", false), { signal });

  // A click leaves the focus on the button too: only the one of the keyboard holds. A list of
  // options is open while it has the focus, and nothing else tells.
  const holdsFocus = (target: EventTarget | null) => barOf(target) !== null && ((target as Element).matches(":focus-visible") || target instanceof HTMLSelectElement);
  area.addEventListener("focusin", ({ target }) => hold("focus", holdsFocus(target)), { signal });
  area.addEventListener("focusout", () => hold("focus", false), { signal });
  area.addEventListener("change", ({ target }) => target instanceof HTMLSelectElement && !target.matches(":focus-visible") && hold("focus", false), { signal });

  // The menus open out of the bars, but their buttons say it.
  const menus = new MutationObserver(() => hold("menu", area.querySelector(`${BAR} [aria-expanded="true"]`) !== null));
  menus.observe(area, { subtree: true, attributeFilter: ["aria-expanded"] });

  const onKey = ({ key, target, ctrlKey, altKey, metaKey }: KeyboardEvent) => {
    if (ctrlKey || altKey || metaKey) return;
    if (key === "Tab") return send({ type: "asked" });
    const inBook = target === document.body || (target instanceof Element && area.contains(target) && !target.closest(`${BAR}, button, a, input, textarea, select`));
    if (inBook && SCROLL_KEYS.includes(key)) send({ type: "turned" });
  };
  window.addEventListener("keydown", onKey, { signal });
  return () => {
    stop.abort();
    menus.disconnect();
  };
}
