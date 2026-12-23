import type { Messages } from "../../i18n";
import { MinusIcon, PlusIcon } from "../../library/icons";
import { MAX_ZOOM, MIN_ZOOM } from "./layout";

interface PdfControlsProps {
  scale: number;
  onZoom: (direction: 1 | -1 | 0) => void;
  t: Messages;
}

/** The zoom. The page is in the footer, as in the other formats. */
export function PdfControls({ scale, onZoom, t }: PdfControlsProps) {
  return (
    <div role="toolbar" aria-label={t.zoom} className="join text-sm">
      <button
        type="button"
        className="btn btn-sm join-item"
        aria-label={t.zoomOut}
        title={t.zoomOut}
        disabled={scale <= MIN_ZOOM}
        onClick={() => onZoom(-1)}
      >
        <MinusIcon />
      </button>
      <button
        type="button"
        className="btn btn-sm join-item min-w-16 tabular-nums"
        aria-label={`${t.zoomReset} (${Math.round(scale * 100)}%)`}
        title={t.zoomReset}
        onClick={() => onZoom(0)}
      >
        {Math.round(scale * 100)}%
      </button>
      <button
        type="button"
        className="btn btn-sm join-item"
        aria-label={t.zoomIn}
        title={t.zoomIn}
        disabled={scale >= MAX_ZOOM}
        onClick={() => onZoom(1)}
      >
        <PlusIcon />
      </button>
    </div>
  );
}
