import { type FormEvent, useState } from "react";
import type { Messages } from "../../i18n";
import { MAX_ZOOM, MIN_ZOOM } from "./layout";

interface PdfControlsProps {
  /** Counted from 0. */
  page: number;
  pageCount: number;
  scale: number;
  onZoom: (direction: 1 | -1 | 0) => void;
  onGoTo: (page: number) => void;
  t: Messages;
}

/** Zoom and "go to page". The reader frame (T17) decides where this bar sits. */
export function PdfControls({ page, pageCount, scale, onZoom, onGoTo, t }: PdfControlsProps) {
  return (
    <div role="toolbar" aria-label={t.pdfControls} className="flex flex-wrap items-center gap-2 text-sm">
      <div role="group" aria-label={t.zoom} className="join">
        <button
          type="button"
          className="btn btn-sm join-item"
          aria-label={t.zoomOut}
          title={t.zoomOut}
          disabled={scale <= MIN_ZOOM}
          onClick={() => onZoom(-1)}
        >
          −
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
          +
        </button>
      </div>
      <PageField page={page} pageCount={pageCount} onGoTo={onGoTo} t={t} />
    </div>
  );
}

function PageField({ page, pageCount, onGoTo, t }: Omit<PdfControlsProps, "scale" | "onZoom">) {
  // While typing, the field keeps the draft; otherwise it follows the scrolling.
  const [draft, setDraft] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wanted = Number.parseInt(draft ?? "", 10);
    if (Number.isFinite(wanted)) onGoTo(Math.min(Math.max(wanted, 1), pageCount) - 1);
    setDraft(null);
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <label className="flex items-center gap-2">
        <span>{t.page}</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={pageCount}
          aria-label={t.goToPage}
          className="input input-sm w-20 tabular-nums"
          value={draft ?? String(page + 1)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => setDraft(null)}
        />
      </label>
      <span className="text-muted tabular-nums">
        {t.pageOf} {pageCount}
      </span>
    </form>
  );
}
