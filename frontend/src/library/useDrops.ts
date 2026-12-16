import { useEffect, useState } from "react";
import type { Backend } from "../contracts";

/** Files dropped on the window go to `onDrop`; tells whether some are over it now. */
export function useDrops(backend: Backend, onDrop: (paths: string[]) => void): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let active = true;
    const subscription = backend.subscribeDrops((event) => {
      if (!active) return;
      setOver(event.type === "over");
      if (event.type === "drop") onDrop(event.paths);
    });
    return () => {
      active = false;
      // If it never subscribed, the Import button still works.
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, onDrop]);
  return over;
}
