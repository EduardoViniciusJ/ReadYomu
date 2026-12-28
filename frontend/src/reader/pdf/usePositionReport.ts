import { useEffect, useMemo, useRef } from "react";
import type { PdfPosition, PdfStep } from "./layout";

/** The position is reported this long after the scrolling stops. */
export const POSITION_DELAY = 400;

const isSame = (a: PdfPosition, b: PdfPosition) => a.page === b.page && a.offset === b.offset && a.x === b.x;

/** `later` waits for the scrolling to settle; a change still pending is sent when the view closes. */
export function usePositionReport(onPosition: (step: PdfStep, pageCount: number) => void, pageCount: number) {
  const latest = useRef({ onPosition, pageCount });
  latest.current = { onPosition, pageCount };
  const pending = useRef<PdfStep | null>(null);
  const last = useRef<PdfStep | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const report = useMemo(() => {
    const send = (step: PdfStep) => {
      clearTimeout(timer.current);
      pending.current = null;
      if (last.current && isSame(last.current.start, step.start) && last.current.order === step.order) return;
      last.current = step;
      latest.current.onPosition(step, latest.current.pageCount);
    };
    return {
      now: send,
      later: (step: PdfStep) => {
        // Reading and jumping never mix in one report: only the first counts as read.
        if (pending.current && pending.current.arrivedBy !== step.arrivedBy) send(pending.current);
        pending.current = step;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => send(step), POSITION_DELAY);
      },
      flush: () => pending.current && send(pending.current),
    };
  }, []);
  useEffect(() => () => void report.flush(), [report]);
  return report;
}
