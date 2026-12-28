import { ALargeSmallIcon, EyeIcon, LayoutTemplateIcon, MouseIcon, PaletteIcon, XIcon } from "lucide-react";
import { type ComponentType, useId, useState } from "react";
import { IconButton } from "../../components/ui/icon-button";
import type { BookFormat, ComfortSettings, ReadingSettings } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { BehaviorTab } from "./BehaviorTab";
import { ComfortTab } from "./ComfortTab";
import { FontTab } from "./FontTab";
import { LayoutTab } from "./LayoutTab";
import { ThemeTab } from "./ThemeTab";

interface SettingsPanelProps {
  settings: ReadingSettings;
  /** Each tab shows only what works for the open book. */
  format: BookFormat;
  onSettings: (next: ReadingSettings) => void;
  comfort: ComfortSettings;
  onComfort: (next: ComfortSettings) => void;
  onClose: () => void;
  t: Messages;
}

export interface TabProps {
  settings: ReadingSettings;
  format: BookFormat;
  change: (next: Partial<ReadingSettings>) => void;
  comfort: ComfortSettings;
  changeComfort: (next: ComfortSettings) => void;
  t: Messages;
}

const TABS: { id: string; name: MessageKey; Icon: ComponentType; Tab: ComponentType<TabProps>; notPdf?: boolean }[] = [
  { id: "font", name: "font", Icon: ALargeSmallIcon, Tab: FontTab, notPdf: true },
  { id: "layout", name: "tabLayout", Icon: LayoutTemplateIcon, Tab: LayoutTab },
  { id: "theme", name: "tabTheme", Icon: PaletteIcon, Tab: ThemeTab },
  { id: "behavior", name: "tabBehavior", Icon: MouseIcon, Tab: BehaviorTab },
  { id: "comfort", name: "tabComfort", Icon: EyeIcon, Tab: ComfortTab },
];

/** The reading settings, in the place of the side panel: the book beside it changes at once. */
export function SettingsPanel({ settings, format, onSettings, comfort, onComfort, onClose, t }: SettingsPanelProps) {
  const ids = useId();
  const tabs = TABS.filter(({ notPdf }) => format !== "pdf" || !notPdf);
  const [open, setOpen] = useState(tabs[0]?.id);
  const change = (next: Partial<ReadingSettings>) => onSettings({ ...settings, ...next });
  return (
    <aside id="reader-panel" aria-labelledby={`${ids}title`} className="flex w-90 shrink-0 flex-col border-l border-border bg-card">
      <div className="flex h-12 shrink-0 items-center gap-2 pr-3 pl-4">
        <h2 id={`${ids}title`} className="flex-1 font-medium">
          {t.readingSettings}
        </h2>
        <IconButton aria-label={t.close} onClick={onClose}>
          <XIcon />
        </IconButton>
      </div>
      <div role="tablist" aria-label={t.readingSettings} className="flex shrink-0 gap-0.5 border-b border-border px-3 pb-2">
        {tabs.map(({ id, name, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${ids}tab-${id}`}
            aria-selected={id === open}
            aria-controls={`${ids}panel`}
            className={`flex flex-auto cursor-pointer flex-col items-center gap-1 rounded-md px-1 py-1.5 text-xs transition-colors ${id === open ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60"}`}
            onClick={() => setOpen(id)}
          >
            <Icon />
            {t[name]}
          </button>
        ))}
      </div>
      <div id={`${ids}panel`} role="tabpanel" aria-labelledby={`${ids}tab-${open}`} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 text-sm">
        {tabs.map(({ id, Tab }) => id === open && <Tab key={id} settings={settings} format={format} change={change} comfort={comfort} changeComfort={onComfort} t={t} />)}
      </div>
    </aside>
  );
}
