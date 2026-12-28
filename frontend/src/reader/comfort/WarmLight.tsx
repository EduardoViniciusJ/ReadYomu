import { useEffect, useState } from "react";
import type { ComfortSettings } from "../../contracts";
import { minutesOfDay, warmActive } from "./schedule";

/** How often the clock is read while the light is on a schedule. */
const LOOK_MS = 10_000;

/** An amber layer over everything, which takes no clicks. */
export function WarmLight({ warm }: { warm: ComfortSettings["warm"] }) {
  const [now, setNow] = useState(() => minutesOfDay(new Date()));
  const scheduled = warm.mode === "schedule";
  useEffect(() => {
    if (!scheduled) return;
    const look = () => setNow(minutesOfDay(new Date()));
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [scheduled]);
  if (!warmActive(warm, now)) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="warm-light"
      className="pointer-events-none fixed inset-0 z-100 bg-[rgb(255_140_0)] mix-blend-multiply"
      style={{ opacity: warm.intensity / 100 }}
    />
  );
}
