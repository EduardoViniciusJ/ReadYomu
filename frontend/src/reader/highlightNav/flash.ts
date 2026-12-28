// The blink of the highlight just jumped to.

export const FLASH_MS = 1600;

/** Blinks the outline; with "reduce motion" it just stays still until it is taken away. */
export function pulse(outline: Element) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  outline.animate?.([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: FLASH_MS });
}
