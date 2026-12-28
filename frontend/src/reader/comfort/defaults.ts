import type { ComfortSettings } from "../../contracts";

/** The same as the first run in Rust: everything off. */
export const NO_COMFORT: ComfortSettings = {
  ruler: { enabled: false, height: 40 },
  warm: { mode: "off", from: 20 * 60, to: 7 * 60, intensity: 30 },
  rest: { enabled: false, minutes: 25 },
};
