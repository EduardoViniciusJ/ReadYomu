import { useId } from "react";
import type { LineGradient } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { GRADIENT_PAIRS, gradientColors } from "../epub/lines/gradient";
import type { PageColors } from "../epub/pageColors";

const NAMES: Record<LineGradient, MessageKey> = {
  blue: "colorBlue",
  green: "colorGreen",
  purple: "colorPurple",
  earth: "gradientEarth",
  teal: "gradientTeal",
};

interface GradientPairsProps {
  chosen: LineGradient;
  page: PageColors;
  onChoose: (pair: LineGradient) => void;
  t: Messages;
}

/** Each pair from one end to the other, as it is on the page. React sets the colors through the CSSOM. */
export function GradientPairs({ chosen, page, onChoose, t }: GradientPairsProps) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={t.gradientColors} className="grid grid-cols-5 gap-2 p-3">
      {(Object.keys(GRADIENT_PAIRS) as LineGradient[]).map((pair) => (
        <label key={pair} className="relative flex cursor-pointer flex-col items-center gap-1.5 text-center text-xs">
          <input type="radio" name={name} className="peer sr-only" checked={pair === chosen} onChange={() => onChoose(pair)} />
          <span
            aria-hidden="true"
            className="grid h-9 w-full place-items-center rounded-md border border-foreground/30 px-1.5 ring-offset-2 ring-offset-background peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
            style={{ background: page.background }}
          >
            <span className="h-1.5 w-full rounded-full" style={{ backgroundImage: `linear-gradient(to right, ${gradientColors(page, pair).join(", ")})` }} />
          </span>
          {t[NAMES[pair]]}
        </label>
      ))}
    </div>
  );
}
