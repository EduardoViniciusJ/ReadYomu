import { BookmarkIcon, HighlighterIcon, type LucideIcon, NotebookPenIcon, SparklesIcon, TableOfContentsIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { IconButton } from "../components/ui/icon-button";
import type { MessageKey, Messages } from "../i18n";

export type SideTab = "ai" | "toc" | "notes" | "notebook" | "bookmarks";

/** From the top. */
export const SIDE_TABS: { tab: SideTab; name: MessageKey; Icon: LucideIcon }[] = [
  { tab: "ai", name: "tabAi", Icon: SparklesIcon },
  { tab: "toc", name: "tabToc", Icon: TableOfContentsIcon },
  { tab: "notes", name: "tabHighlights", Icon: HighlighterIcon },
  { tab: "notebook", name: "tabNotebook", Icon: NotebookPenIcon },
  { tab: "bookmarks", name: "bookmarks", Icon: BookmarkIcon },
];

interface PanelStripProps {
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  /** How many things some of them have. */
  counts: Partial<Record<SideTab, number>>;
  onClose: () => void;
  t: Messages;
}

/** The tabs of the side panel, as a strip of icons. The arrows only move the focus: the terminal of the AI would take it. */
export function PanelStrip({ tab, onTab, counts, onClose, t }: PanelStripProps) {
  const [reached, setReached] = useState<SideTab | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]"));
    const at = tabs.indexOf(event.target as HTMLElement);
    const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault();
    tabs[(to + tabs.length) % tabs.length]?.focus();
  };
  return (
    <div className="flex w-13.5 shrink-0 flex-col items-center gap-1.5 border-l border-border py-2.5">
      <div role="tablist" aria-orientation="vertical" aria-label={t.sidePanel} className="flex flex-col gap-1.5" onKeyDown={onKeyDown} onBlur={() => setReached(null)}>
        {SIDE_TABS.map(({ tab: each, name, Icon }) => {
          const count = counts[each] ?? 0;
          return (
            <IconButton
              key={each}
              role="tab"
              id={`tab-${each}`}
              aria-label={count > 0 ? `${t[name]} ${count}` : t[name]}
              hint={t[name]}
              aria-selected={tab === each}
              aria-controls={`panel-${each}`}
              tabIndex={(reached ?? tab) === each ? 0 : -1}
              chosen={tab === each}
              className="relative size-9.5 text-muted-foreground aria-selected:text-active"
              onFocus={() => setReached(each)}
              onClick={() => onTab(each)}
            >
              <Icon className="size-4.5" />
              {count > 0 && (
                <span aria-hidden="true" className="absolute right-0 bottom-0 rounded-full bg-card px-1 text-[0.625rem] leading-3.5 text-muted-foreground tabular-nums">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </IconButton>
          );
        })}
      </div>
      <IconButton className="mt-auto size-9.5" aria-label={t.closePanel} onClick={onClose}>
        <XIcon className="size-4.5" />
      </IconButton>
    </div>
  );
}
