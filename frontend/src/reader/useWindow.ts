import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend } from "../contracts";

export function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

/** The whole screen for the window, until the reader closes. */
export function useFullScreen(backend: Backend, onError: (reason: unknown) => void) {
  const [on, setOn] = useState(false);
  const current = useRef(on);
  current.current = on;
  const change = useCallback(
    (next: boolean) =>
      void backend.setFullScreen(next).then(() => setOn(next), onError),
    [backend, onError],
  );
  useEffect(
    () => () => {
      if (current.current) backend.setFullScreen(false).catch(() => {});
    },
    [backend],
  );
  return [on, change] as const;
}
