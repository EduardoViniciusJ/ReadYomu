import { BlendIcon, PaletteIcon, TextIcon } from "lucide-react";
import type { LineMode, ReadingSettings } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { pageColors } from "../epub/pageColors";
import { GradientPairs } from "./GradientPairs";
import { type Card, Cards } from "./parts";
import { TrioColors } from "./TrioColors";

const MODES: Card<LineMode>[] = [
  { value: "off", name: "lineOff", icon: <TextIcon /> },
  { value: "gradient", name: "lineGradient", icon: <BlendIcon /> },
  { value: "three", name: "lineThree", icon: <PaletteIcon /> },
];
const HINTS: Partial<Record<LineMode, MessageKey>> = { gradient: "lineGradientHint", three: "lineThreeHint" };

interface LineColorsProps {
  settings: ReadingSettings;
  change: (next: Partial<ReadingSettings>) => void;
  t: Messages;
}

/** How the lines are colored and, below, only the colors of the chosen mode. */
export function LineColors({ settings, change, t }: LineColorsProps) {
  const { lineMode, lineGradient, lineTrio } = settings;
  const page = pageColors(settings);
  const hint = HINTS[lineMode];
  return (
    <div>
      <Cards title={t.lineColors} cards={MODES} chosen={lineMode} onChoose={(mode) => change({ lineMode: mode })} t={t} />
      {hint && <p className="px-3 text-xs text-muted-foreground">{t[hint]}</p>}
      {lineMode === "gradient" && <GradientPairs chosen={lineGradient} page={page} onChoose={(pair) => change({ lineGradient: pair })} t={t} />}
      {lineMode === "three" && <TrioColors trio={lineTrio} page={page} onChange={(trio) => change({ lineTrio: trio })} t={t} />}
    </div>
  );
}
