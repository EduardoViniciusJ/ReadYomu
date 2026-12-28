import { BookmarkIcon } from "lucide-react";
import { Tooltip } from "../components/ui/tooltip";
import type { ReadingSettings } from "../contracts";
import type { Messages } from "../i18n";
import { contrast, type PageColors, pageColors } from "./epub/pageColors";

const ON_LIGHT = { marked: "#0969DA", empty: "#626870" };
const ON_DARK = { marked: "#4493F8", empty: "#A3A3A3" };
/** WCAG AA for what is not text. */
const MIN_CONTRAST = 3;

/** Blue or gray, or the color of the text where that one would not show on the page. */
export function cornerColor(page: PageColors, marked: boolean): string {
  const color = (page.dark ? ON_DARK : ON_LIGHT)[marked ? "marked" : "empty"];
  return contrast(color, page.background) >= MIN_CONTRAST ? color : page.text;
}

interface BookmarkCornerProps {
  marked: boolean;
  onToggle: () => void;
  settings: ReadingSettings;
  isPdf: boolean;
  t: Messages;
}

/** The corner of the page: a marked one always shows, an empty one comes with the bars. */
export function BookmarkCorner({ marked, onToggle, settings, isPdf, t }: BookmarkCornerProps) {
  // Beside a PDF page there is the app: its corner has a background of its own, in components.css.
  const color = isPdf ? undefined : cornerColor(pageColors(settings), marked);
  return (
    <Tooltip text={`${t.bookmark} (Ctrl+D)`}>
      <button type="button" data-bar="corner" aria-label={t.bookmark} aria-keyshortcuts="Control+D" aria-pressed={marked} style={{ color }} onClick={onToggle}>
        <BookmarkIcon className="h-9.5 w-7.5" fill={marked ? "currentColor" : "none"} />
      </button>
    </Tooltip>
  );
}
