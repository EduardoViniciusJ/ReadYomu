import { ChevronLeftIcon, ChevronRightIcon, ListFilterIcon } from "lucide-react";
import { Button } from "../../components/ui/button";
import { IconButton } from "../../components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import type { HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import { ColorFilter } from "../annotations/ColorFilter";

interface HighlightCounterProps {
  at: number | null;
  total: number;
  color: HighlightColor | null;
  onColor: (color: HighlightColor | null) => void;
  onJump: (direction: 1 | -1) => void;
  t: Messages;
}

/** "Highlight 4 of 12" in the footer, with the arrows and the color to jump through. */
export function HighlightCounter({ at, total, color, onColor, onJump, t }: HighlightCounterProps) {
  const many = total === 1 ? t.highlightCountOne : t.highlightCountMany;
  const long = at === null ? `${total} ${many}` : `${t.highlightLabel} ${at} ${t.pageOf} ${total}`;
  return (
    // Sized by the footer, which the side panel narrows; in the narrowest, the keys and marks remain.
    <div className="flex shrink-0 items-center gap-0.5 whitespace-nowrap @max-lg:hidden">
      <IconButton size="icon-xs" aria-label={t.previousHighlight} hint={`${t.previousHighlight} ([)`} disabled={total === 0} onClick={() => onJump(-1)}>
        <ChevronLeftIcon />
      </IconButton>
      <p role="status" aria-label={t.highlightLabel} className="tabular-nums">
        <span className="@max-4xl:hidden">{long}</span>
        <span aria-hidden="true" className="@4xl:hidden">
          {at === null ? total : `${at}/${total}`}
        </span>
      </p>
      <IconButton size="icon-xs" aria-label={t.nextHighlight} hint={`${t.nextHighlight} (])`} disabled={total === 0} onClick={() => onJump(1)}>
        <ChevronRightIcon />
      </IconButton>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={t.filterByColor} title={t.filterByColor} chosen={color !== null}>
            <ListFilterIcon />
          </Button>
        </PopoverTrigger>
        <PopoverContent aria-label={t.filterByColor} side="top" sideOffset={4} collisionPadding={8} className="max-w-80">
          <ColorFilter color={color} onPick={onColor} t={t} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
