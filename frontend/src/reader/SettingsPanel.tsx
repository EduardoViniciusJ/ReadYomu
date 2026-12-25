import { type ReactNode, useId } from "react";
import type { Columns, PageTheme, ReadingFont, ReadingSettings } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { type PageColors as PageColorSet, pageColors, PRESET_COLORS } from "./epub/pageColors";
import { CloseIcon, ColumnsIcon, LinesIcon, PaletteIcon, SpacingIcon } from "./icons";

interface SettingsPanelProps {
  settings: ReadingSettings;
  onSettings: (next: ReadingSettings) => void;
  onClose: () => void;
  t: Messages;
}

/** The limits are Rust's (crates/domain/src/reading.rs). */
const FONT_SIZE = { least: 14, most: 32 };

/** Any value Rust accepts can be saved; the card closest to it shows as chosen. */
const SPACINGS: Card<number>[] = [
  { value: 140, name: "spacingSmall", icon: <SpacingIcon lines={3} /> },
  { value: 160, name: "spacingMedium", icon: <SpacingIcon lines={4} /> },
  { value: 200, name: "spacingLarge", icon: <SpacingIcon lines={5} /> },
];
const WIDTHS: Card<number>[] = [
  { value: 560, name: "widthNarrow", icon: <LinesIcon lines={8} /> },
  { value: 680, name: "widthMedium", icon: <LinesIcon lines={12} /> },
  { value: 840, name: "widthWide", icon: <LinesIcon lines={16} /> },
];
const COLUMNS: Card<Columns>[] = [
  { value: "one", name: "columnsOne", icon: <ColumnsIcon count={1} /> },
  { value: "two", name: "columnsTwo", icon: <ColumnsIcon count={2} /> },
  { value: "auto", name: "columnsAuto", icon: <ColumnsIcon count="auto" /> },
];

interface Card<T> {
  value: T;
  name: MessageKey;
  icon: ReactNode;
}

function closest(cards: Card<number>[], value: number): number {
  return cards.reduce((best, card) => (Math.abs(card.value - value) < Math.abs(best - value) ? card.value : best), cards[0]?.value ?? value);
}

const THEMES: { theme: PageTheme; name: MessageKey }[] = [
  { theme: "light", name: "pageWhite" },
  { theme: "sepia", name: "pageSepia" },
  { theme: "dark", name: "pageBlack" },
  { theme: "custom", name: "pageCustom" },
];

/** "Aa", for EPUB and TXT, in the place of the side panel. */
export function SettingsPanel({ settings, onSettings, onClose, t }: SettingsPanelProps) {
  const ids = useId();
  const change = (next: Partial<ReadingSettings>) => onSettings({ ...settings, ...next });
  const fonts: Record<ReadingFont, string> = { serif: t.fontSerif, sans: t.fontSans };
  return (
    <aside id="reader-panel" aria-labelledby={`${ids}title`} className="flex w-90 shrink-0 flex-col border-l border-base-300 bg-secondary">
      <div className="flex shrink-0 items-center gap-2 h-14 border-b border-base-300 pr-3 pl-4">
        <h2 id={`${ids}title`} className="flex-1 font-medium">
          {t.readingSettings}
        </h2>
        <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={t.close} title={t.close} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 divide-y divide-base-300 overflow-y-auto px-4 text-sm">
        <Section title={t.font} htmlFor={`${ids}font`}>
          <select
            id={`${ids}font`}
            className="select select-sm w-full"
            value={settings.font}
            onChange={(event) => change({ font: event.target.value as ReadingFont })}
          >
            {(Object.entries(fonts) as [ReadingFont, string][]).map(([font, name]) => (
              <option key={font} value={font}>
                {name}
              </option>
            ))}
          </select>
        </Section>
        <Section title={t.fontSize} htmlFor={`${ids}size`}>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="w-4 text-center text-xs font-semibold">
              A
            </span>
            <input
              id={`${ids}size`}
              type="range"
              className="range range-primary range-sm flex-1"
              min={FONT_SIZE.least}
              max={FONT_SIZE.most}
              step={1}
              value={settings.fontSize}
              aria-valuetext={`${settings.fontSize} px`}
              onChange={(event) => change({ fontSize: Number(event.target.value) })}
            />
            <span aria-hidden="true" className="w-4 text-center text-xl font-semibold">
              A
            </span>
          </div>
        </Section>
        <PageColors settings={settings} onChange={change} t={t} />
        <Cards title={t.lineSpacing} cards={SPACINGS} chosen={closest(SPACINGS, settings.lineSpacing)} onChoose={(lineSpacing) => change({ lineSpacing })} t={t} />
        <Cards title={t.columnWidth} cards={WIDTHS} chosen={closest(WIDTHS, settings.columnWidth)} onChoose={(columnWidth) => change({ columnWidth })} t={t} />
        <Cards title={t.columns} cards={COLUMNS} chosen={settings.columns} onChoose={(columns) => change({ columns })} t={t} />
      </div>
    </aside>
  );
}

function Section({ title, htmlFor, children }: { title: string; htmlFor: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 py-4">
      <label htmlFor={htmlFor} className="font-medium">
        {title}
      </label>
      {children}
    </section>
  );
}

interface PageColorsProps {
  settings: ReadingSettings;
  onChange: (next: Partial<ReadingSettings>) => void;
  t: Messages;
}

function PageColors({ settings, onChange, t }: PageColorsProps) {
  const name = useId();
  return (
    <section className="flex flex-col gap-3 py-4">
      <h3 id={`${name}title`} className="font-medium">
        {t.pageTheme}
      </h3>
      <div role="radiogroup" aria-labelledby={`${name}title`} className="flex gap-4">
        {THEMES.map(({ theme, name: label }) => (
          <label key={theme} className="relative flex w-16 cursor-pointer flex-col items-center gap-1.5 text-xs">
            <input
              type="radio"
              name={name}
              className="peer sr-only"
              checked={settings.pageTheme === theme}
              onChange={() => onChange({ pageTheme: theme })}
            />
            <Circle colors={pageColors({ ...settings, pageTheme: theme })} custom={theme === "custom"} />
            {t[label]}
          </label>
        ))}
      </div>
      {settings.pageTheme === "custom" && <ColorPicker color={settings.customColor} onColor={(customColor) => onChange({ customColor })} t={t} />}
    </section>
  );
}

/** The ring shows the chosen one and the keyboard focus. React sets the color through the CSSOM. */
function Circle({ colors, custom = false }: { colors: PageColorSet; custom?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 place-items-center rounded-full border border-base-content/30 ring-offset-2 ring-offset-secondary peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-primary"
      style={{ background: colors.background, color: colors.text }}
    >
      {custom && <PaletteIcon />}
    </span>
  );
}

/** Ready-made colors and any other through the system's own picker. */
function ColorPicker({ color, onColor, t }: { color: string; onColor: (color: string) => void; t: Messages }) {
  const name = useId();
  const other = !PRESET_COLORS.includes(color);
  return (
    <div role="radiogroup" aria-label={t.customColor} className="flex flex-wrap items-center gap-2 rounded-box bg-base-100 p-3">
      {PRESET_COLORS.map((preset) => (
        <label key={preset} className="relative cursor-pointer" title={preset}>
          <input type="radio" name={name} className="peer sr-only" aria-label={preset} checked={preset === color} onChange={() => onColor(preset)} />
          <span
            aria-hidden="true"
            className="block size-7 rounded-full border border-base-content/30 ring-offset-2 ring-offset-base-100 peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-primary"
            style={{ background: preset }}
          />
        </label>
      ))}
      <label className={`flex cursor-pointer items-center gap-2 rounded-field px-2 py-1 text-xs ${other ? "bg-selected text-selected-text" : "hover:bg-selected/60"}`}>
        <input
          type="color"
          className="size-7 cursor-pointer rounded-full border border-base-content/30 bg-transparent"
          value={color}
          onChange={(event) => onColor(event.target.value)}
        />
        {t.otherColor}
      </label>
    </div>
  );
}

interface CardsProps<T> {
  title: string;
  cards: Card<T>[];
  chosen: T;
  onChoose: (value: T) => void;
  t: Messages;
}

function Cards<T extends string | number>({ title, cards, chosen, onChoose, t }: CardsProps<T>) {
  const name = useId();
  return (
    <section className="flex flex-col gap-3 py-4">
      <h3 id={`${name}title`} className="font-medium">
        {title}
      </h3>
      <div role="radiogroup" aria-labelledby={`${name}title`} className="grid grid-cols-3 gap-2">
        {cards.map((card) => (
          <label
            key={card.value}
            className="relative flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-control bg-base-100 px-2 py-3 text-xs transition-colors hover:bg-selected/60 has-checked:border-primary has-checked:bg-selected has-checked:font-medium has-checked:text-selected-text has-focus-visible:outline-2 has-focus-visible:outline-primary"
          >
            <input type="radio" name={name} className="sr-only" checked={card.value === chosen} onChange={() => onChoose(card.value)} />
            {card.icon}
            {t[card.name]}
          </label>
        ))}
      </div>
    </section>
  );
}
