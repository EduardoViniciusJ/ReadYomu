import type { Messages } from "../i18n";
import type { TocItem } from "./types";

interface SidePanelProps {
  /** Null while the book opens. */
  toc: TocItem[] | null;
  currentHref: string | null;
  onGoTo: (href: string) => void;
  t: Messages;
}

/** Right panel. Only the table of contents works now; AI (T29) and notes (T27) come later. */
export function SidePanel({ toc, currentHref, onGoTo, t }: SidePanelProps) {
  return (
    <aside id="reader-panel" aria-label={t.sidePanel} className="flex w-90 shrink-0 flex-col border-l border-base-300 bg-base-200">
      <div role="tablist" aria-label={t.sidePanel} className="tabs tabs-border shrink-0 px-2">
        <button type="button" role="tab" disabled aria-selected={false} className="tab" title={t.comingSoon}>
          {t.tabAi}
        </button>
        <button type="button" role="tab" disabled aria-selected={false} className="tab" title={t.comingSoon}>
          {t.tabNotes}
        </button>
        <button type="button" role="tab" id="tab-toc" aria-selected aria-controls="panel-toc" className="tab tab-active">
          {t.tabToc}
        </button>
      </div>
      <div id="panel-toc" role="tabpanel" aria-labelledby="tab-toc" className="min-h-0 flex-1 overflow-y-auto p-2">
        {toc?.length === 0 && <p className="p-2 text-sm text-muted">{t.noToc}</p>}
        {toc && toc.length > 0 && <TocList items={toc} currentHref={currentHref} onGoTo={onGoTo} />}
      </div>
    </aside>
  );
}

function TocList({ items, currentHref, onGoTo }: { items: TocItem[]; currentHref: string | null; onGoTo: (href: string) => void }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item, index) => (
        <li key={`${index}-${item.href}`}>
          <button
            type="button"
            aria-current={item.href === currentHref ? "location" : undefined}
            className="w-full rounded-field px-2 py-1.5 text-left text-sm hover:bg-base-300 aria-[current]:bg-primary aria-[current]:text-primary-content"
            onClick={() => onGoTo(item.href)}
          >
            {item.label.trim() || "…"}
          </button>
          {item.subitems && item.subitems.length > 0 && (
            <div className="pl-4">
              <TocList items={item.subitems} currentHref={currentHref} onGoTo={onGoTo} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
