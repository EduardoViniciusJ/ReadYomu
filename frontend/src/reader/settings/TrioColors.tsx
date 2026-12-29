import type { LineTrio } from "../../contracts";
import type { Messages } from "../../i18n";
import { type PageColors, readableTone } from "../epub/pageColors";

interface TrioColorsProps {
  trio: LineTrio;
  page: PageColors;
  onChange: (trio: LineTrio) => void;
  t: Messages;
}

/** The three colors as they were picked, and a word when the page shows another tone of one. */
export function TrioColors({ trio, page, onChange, t }: TrioColorsProps) {
  const change = (at: number, color: string) => onChange(trio.map((old, index) => (index === at ? color : old)) as unknown as LineTrio);
  const adjusted = trio.some((color) => readableTone(color, page) !== color);
  return (
    <div className="flex flex-col gap-2.5 p-3">
      <div role="group" aria-label={t.trioColors} className="grid grid-cols-3 gap-2">
        {trio.map((color, index) => (
          <label key={index} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-accent/60">
            <input
              type="color"
              className="size-7 cursor-pointer rounded-full border border-foreground/30 bg-transparent"
              value={color}
              onChange={(event) => change(index, event.target.value)}
            />
            {t.trioColor.replace("{place}", String(index + 1))}
          </label>
        ))}
      </div>
      {adjusted && (
        <p role="status" className="text-xs text-muted-foreground">
          {t.trioAdjusted}
        </p>
      )}
    </div>
  );
}
