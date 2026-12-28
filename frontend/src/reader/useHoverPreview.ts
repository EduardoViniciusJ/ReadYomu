import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** How long the mouse rests on a link before its preview opens. */
export const PREVIEW_DELAY_MS = 400;
/** Time to go from the link to the balloon. */
export const LEAVE_DELAY_MS = 250;

export interface HoverPreview<T> {
  /** The mouse is on a link; `rect` is where it is on the app's screen. */
  over(link: unknown, rect: () => DOMRect, load: () => Promise<T | null>): void;
  /** It left the link or the balloon. */
  out(): void;
  /** It is on the balloon. */
  stay(): void;
  close(): void;
}

/** Shows what `load` gives for the link under the mouse. Nothing to show opens nothing. */
export function useHoverPreview<T>() {
  const [shown, setShown] = useState<{ content: T; rect: DOMRect } | null>(null);
  const link = useRef<unknown>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    link.current = null;
    setShown(null);
  }, []);
  useEffect(() => close, [close]);

  const hover = useMemo((): HoverPreview<T> => {
    const open = async (wanted: unknown, rect: () => DOMRect, load: () => Promise<T | null>) => {
      const content = await load().catch(() => null);
      if (content && link.current === wanted) setShown({ content, rect: rect() });
    };
    return {
      over: (next, rect, load) => {
        clearTimeout(timer.current);
        // Back on the link of the balloon.
        if (link.current === next) return;
        link.current = null;
        timer.current = setTimeout(() => {
          setShown(null);
          link.current = next;
          void open(next, rect, load);
        }, PREVIEW_DELAY_MS);
      },
      out: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(close, LEAVE_DELAY_MS);
      },
      stay: () => clearTimeout(timer.current),
      close,
    };
  }, [close]);
  return { shown, hover };
}
