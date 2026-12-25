import type { ReactNode } from "react";
import type { PdfFit } from "../../contracts";
import type { Messages } from "../../i18n";
import { MinusIcon, PlusIcon } from "../../library/icons";
import { FitPageIcon, FitWidthIcon } from "../icons";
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
    <div role="toolbar" aria-label={t.zoom} className="flex gap-2 text-sm">
      <div className="join">
        <Fit name={t.fitPage} keys="Ctrl 0" chosen={fit === "page"} onChoose={() => onFit("page")}>
          <FitPageIcon />
        </Fit>
        <Fit name={t.fitWidth} chosen={fit === "width"} onChoose={() => onFit("width")}>
          <FitWidthIcon />
        </Fit>
      </div>
      <div className="join">
        <button type="button" className="btn btn-sm join-item" aria-label={t.zoomOut} title={t.zoomOut} disabled={scale <= MIN_ZOOM} onClick={() => onZoom(-1)}>
          <MinusIcon />
        </button>
        <button type="button" className="btn btn-sm join-item min-w-16 tabular-nums" aria-label={`${t.zoomReset} (${percent}%)`} title={t.zoomReset} onClick={onReset}>
          {percent}%
        </button>
        <button type="button" className="btn btn-sm join-item" aria-label={t.zoomIn} title={t.zoomIn} disabled={scale >= MAX_ZOOM} onClick={() => onZoom(1)}>
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

function Fit({ name, keys, chosen, onChoose, children }: { name: string; keys?: string; chosen: boolean; onChoose: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`btn btn-sm join-item ${chosen ? "btn-chosen" : ""}`}
      aria-label={name}
      title={keys ? `${name} (${keys})` : name}
      aria-pressed={chosen}
      onClick={onChoose}
    >
      {children}
    </button>
  );
}
