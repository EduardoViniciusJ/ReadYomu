import { type LucideIcon, RotateCcwIcon, RotateCwIcon, ScanSearchIcon, SquareSplitHorizontalIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button, ButtonGroup } from "../../components/ui/button";
import { IconButton } from "../../components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import type { PdfPageView } from "../../contracts";
import type { Messages } from "../../i18n";
import { Switch } from "../settings/parts";
import { turnAll, turnPage } from "./turns";

interface PagesMenuProps {
  view: PdfPageView;
  onView: (view: PdfPageView) => void;
  /** The one on screen, from 0. */
  page: number;
  /** They were looked for and not found. */
  noMargins: boolean;
  /** The user is marking an area to enlarge. */
  picking: boolean;
  onPicking: (picking: boolean) => void;
  t: Messages;
}

/** How the pages of this PDF are shown, and the area to enlarge. */
export function PagesMenu({ view, onView, page, noMargins, picking, onPicking, t }: PagesMenuProps) {
  const isChanged = view.cropMargins || view.splitPages || view.turn !== 0 || view.pageTurns.length > 0;
  return (
    <ButtonGroup>
      <Popover>
        <PopoverTrigger asChild>
          <IconButton variant="outline" aria-label={t.arrangePages} chosen={isChanged}>
            <SquareSplitHorizontalIcon />
          </IconButton>
        </PopoverTrigger>
        <PopoverContent aria-label={t.arrangePages} align="center" sideOffset={6} collisionPadding={8} className="w-80 p-0" onKeyDown={(event) => event.key !== "Escape" && event.stopPropagation()}>
          <Switch title={t.cropMargins} hint={noMargins ? t.noMargins : undefined} on={view.cropMargins} onChange={(cropMargins) => onView({ ...view, cropMargins })} />
          <Switch title={t.splitPages} hint={t.splitPagesHint} on={view.splitPages} onChange={(splitPages) => onView({ ...view, splitPages })} />
          <Turns name={t.turnThisPage} onTurn={(by) => onView(turnPage(view, page, by))} t={t} />
          <Turns name={t.turnAllPages} onTurn={(by) => onView(turnAll(view, page, by))} t={t} />
        </PopoverContent>
      </Popover>
      <IconButton variant="outline" aria-label={t.enlargeArea} hint={`${t.enlargeArea}. ${t.enlargeAreaHint}`} chosen={picking} aria-pressed={picking} onClick={() => onPicking(!picking)}>
        <ScanSearchIcon />
      </IconButton>
    </ButtonGroup>
  );
}

function Turns({ name, onTurn, t }: { name: string; onTurn: (by: 90 | -90) => void; t: Messages }): ReactNode {
  const button = (by: 90 | -90, side: string, Icon: LucideIcon) => (
    <Button size="icon" aria-label={`${name} ${side}`} title={`${name} ${side}`} onClick={() => onTurn(by)}>
      <Icon />
    </Button>
  );
  return (
    <div className="flex items-center gap-3 p-3">
      <span className="min-w-0 flex-1 font-medium">{name}</span>
      <ButtonGroup>
        {button(-90, t.turnLeft, RotateCcwIcon)}
        {button(90, t.turnRight, RotateCwIcon)}
      </ButtonGroup>
    </div>
  );
}
