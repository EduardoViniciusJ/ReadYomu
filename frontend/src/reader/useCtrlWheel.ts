import { useEffect, useRef } from "react";
import type { ReadingSettings } from "../contracts";

/** The limits are Rust's (crates/domain/src/reading.rs). */
const FONT_SIZE = { least: 14, most: 32, step: 2 };
/** A notch of a mouse wheel scrolls about 100 pixels; a touchpad, a few at a time. */
const STEP_DELTA = 50;
const LINE_PIXELS = 40;
const PAGE_PIXELS = 800;

/**
 * Ctrl with the mouse wheel: one step bigger or smaller per notch, instead of the
 * WebView's own zoom. The book's frame sends its wheel here too (protect.ts).
 */
export function useCtrlWheel(onStep: (direction: 1 | -1) => void) {
  const latest = useRef(onStep);
  latest.current = onStep;
  useEffect(() => {
    let scrolled = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? PAGE_PIXELS : 1);
      // Turning back starts over.
      scrolled = Math.sign(delta) === Math.sign(scrolled) ? scrolled + delta : delta;
      if (Math.abs(scrolled) < STEP_DELTA) return;
      latest.current(scrolled < 0 ? 1 : -1);
      scrolled = 0;
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
}

/** The text of an EPUB or a TXT one step bigger or smaller. */
export function resized(settings: ReadingSettings, direction: 1 | -1): ReadingSettings {
  const fontSize = Math.min(FONT_SIZE.most, Math.max(FONT_SIZE.least, settings.fontSize + direction * FONT_SIZE.step));
  return { ...settings, fontSize };
}
