import { MinusIcon, MoveHorizontalIcon, MoveVerticalIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button, ButtonGroup } from "../../components/ui/button";
import { IconButton } from "../../components/ui/icon-button";
import type { PdfFit } from "../../contracts";
import type { Messages } from "../../i18n";
import { MAX_ZOOM, MIN_ZOOM } from "./layout";

interface PdfControlsProps {
  fit: PdfFit;
  /** What is on screen, whatever the fit. */
  scale: number;
  onFit: (fit: PdfFit) => void;
  onZoom: (direction: 1 | -1) => void;
  /** Back to the real size. */
  onReset: () => void;
  t: Messages;
}

/** The zoom and the fit. The page is in the footer, as in the other formats. */
export function PdfControls({ fit, scale, onFit, onZoom, onReset, t }: PdfControlsProps) {
  const percent = Math.round(scale * 100);
  return (
    <div role="toolbar" aria-label={t.zoom} className="flex flex-wrap justify-center gap-2 text-sm">
      <ButtonGroup>
        <Fit name={t.fitPage} keys="Ctrl 0" chosen={fit === "page"} onChoose={() => onFit("page")}>
          <MoveVerticalIcon />
        </Fit>
        <Fit name={t.fitWidth} chosen={fit === "width"} onChoose={() => onFit("width")}>
          <MoveHorizontalIcon />
        </Fit>
      </ButtonGroup>
      <ButtonGroup>
        <IconButton variant="outline" aria-label={t.zoomOut} disabled={scale <= MIN_ZOOM} onClick={() => onZoom(-1)}>
          <MinusIcon />
        </IconButton>
        <Button className="min-w-16 tabular-nums" aria-label={`${t.zoomReset} (${percent}%)`} title={t.zoomReset} onClick={onReset}>
          {percent}%
        </Button>
        <IconButton variant="outline" aria-label={t.zoomIn} disabled={scale >= MAX_ZOOM} onClick={() => onZoom(1)}>
          <PlusIcon />
        </IconButton>
      </ButtonGroup>
    </div>
  );
}

function Fit({ name, keys, chosen, onChoose, children }: { name: string; keys?: string; chosen: boolean; onChoose: () => void; children: ReactNode }) {
  return (
    <IconButton
      variant="outline"
      hint={keys ? `${name} (${keys})` : name}
      chosen={chosen}
      aria-label={name}
      aria-pressed={chosen}
      onClick={onChoose}
    >
      {children}
    </IconButton>
  );
}
