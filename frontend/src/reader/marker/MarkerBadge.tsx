import { HighlighterIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { BookFormat, HighlightColor, ReadingSettings } from "../../contracts";
import type { Messages } from "../../i18n";
import { useColorNames } from "../annotations/ColorNames";
import { rememberColor, useLastColor } from "../annotations/colors";
import { Swatches } from "../annotations/menus";
import { useNarrowMargin } from "./sideRoom";

interface Props {
  format: BookFormat;
  settings: ReadingSettings;
  onExit: () => void;
  /** A click here must not take the keyboard away from the book. */
  focusBook: () => void;
  t: Messages;
}

/**
 * Says that the marker mode is on and in which color, also with the bars hidden. It stands in
 * the side margin, halfway down, away from where the mouse brings the bars.
 */
export function MarkerBadge({ format, settings, onExit, focusBook, t }: Props) {
  const color = useLastColor();
  const name = useColorNames(t).nameOf(color);
  const sign = useRef<HTMLDivElement>(null);
  const narrow = useNarrowMargin(sign, format, settings);
  const [opened, setOpened] = useState(false);
  const label = `${t.markerOn}: ${name}`;

  const paint = (chosen: HighlightColor) => {
    rememberColor(chosen);
    setOpened(false);
    focusBook();
  };
  const exit = () => {
    onExit();
    focusBook();
  };
  return (
    <div
      ref={sign}
      role="region"
      aria-label={label}
      title={label}
      className="absolute top-1/2 left-1 z-10 flex -translate-y-1/2 flex-col items-center gap-2 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-md"
    >
      <span role="status" className="sr-only">
        {t.toolMarker}: {name}
      </span>
      {narrow ? (
        <Button variant="ghost" size="icon" className="size-6" aria-label={label} aria-expanded={opened} onClick={() => setOpened(!opened)}>
          <span className="swatch size-4" data-color={color} />
        </Button>
      ) : (
        <HighlighterIcon aria-hidden="true" className="mt-1.5 size-4" />
      )}
      {(!narrow || opened) && (
        <>
          <div className="[&>[role=group]]:flex-col [&>[role=group]]:px-0.5">
            <Swatches chosen={color} onPaint={paint} t={t} />
          </div>
          <Button variant="ghost" size="icon" className="size-7" aria-label={t.markerExit} title={`${t.markerExit} (Esc)`} onClick={exit}>
            <XIcon />
          </Button>
        </>
      )}
    </div>
  );
}
