import { useCallback, useEffect, useRef, useState } from "react";
import type { ComfortSettings } from "../../contracts";
import { inFront } from "../../stats/useReadingTime";
import { isDue, NEW_TIMER, type RestTimer, snooze, tick } from "./restTimer";

const LOOK_MS = 1_000;

/** Lives above the reader: changing books does not start the count again. */
export function useRestReminder(rest: ComfortSettings["rest"], bookOpen: boolean) {
  const timer = useRef<RestTimer>(NEW_TIMER);
  const [due, setDue] = useState(false);
  const latest = useRef({ rest, bookOpen });
  latest.current = { rest, bookOpen };

  useEffect(() => {
    timer.current = NEW_TIMER;
    setDue(false);
    if (!rest.enabled) return;
    let last = performance.now();
    const look = () => {
      const now = performance.now();
      const { rest, bookOpen } = latest.current;
      timer.current = tick(timer.current, now - last, bookOpen && inFront(), rest);
      last = now;
      setDue(isDue(timer.current, rest));
    };
    const interval = setInterval(look, LOOK_MS);
    return () => clearInterval(interval);
  }, [rest.enabled]);

  const rested = useCallback(() => {
    timer.current = NEW_TIMER;
    setDue(false);
  }, []);
  const later = useCallback(() => {
    timer.current = snooze(timer.current, latest.current.rest);
    setDue(false);
  }, []);
  return { due, rested, later };
}
