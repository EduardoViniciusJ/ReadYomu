import { useId } from "react";
import type { PageTheme, PdfTheme, ReadingSettings } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { type PageColors, pageColors, PRESET_COLORS } from "../epub/pageColors";
import { Group, Switch } from "./parts";
import type { TabProps } from "./SettingsPanel";

const THEMES: { theme: PageTheme; name: MessageKey }[] = [
  { theme: "light", name: "pageWhite" },
  { theme: "sepia", name: "pageSepia" },
  { theme: "gray", name: "pageGray" },
  { theme: "dark", name: "pageBlack" },
  { theme: "contrast", name: "pageContrast" },
  { theme: "custom", name: "pageCustom" },
];
const PDF_THEMES: { theme: PdfTheme; name: MessageKey }[] = [
  { theme: "light", name: "pageOriginal" },
  { theme: "dark", name: "themeDark" },
];

export function ThemeTab({ settings, format, change, t }: TabProps) {
  if (format === "pdf") {
    const dark = settings.pdfTheme === "dark";
    return (
      <Group title={t.pageTheme}>
        <Tiles
          title={t.pageTheme}
          tiles={PDF_THEMES.map(({ theme, name }) => ({ value: theme, name, colors: pageColors({ ...settings, pageTheme: theme }) }))}
          chosen={settings.pdfTheme}
          onChoose={(pdfTheme) => change({ pdfTheme })}
          t={t}
        />
        {dark && <Switch title={t.keepImages} hint={t.keepImagesHint} on={settings.pdfKeepImages} onChange={(pdfKeepImages) => change({ pdfKeepImages })} />}
      </Group>
    );
  }
  return (
    <Group title={t.pageTheme}>
      <Tiles
        title={t.pageTheme}
        tiles={THEMES.map(({ theme, name }) => ({ value: theme, name, colors: pageColors({ ...settings, pageTheme: theme }) }))}
        chosen={settings.pageTheme}
        onChoose={(pageTheme) => change({ pageTheme })}
        t={t}
      />
      {settings.pageTheme === "custom" && <ColorPicker color={settings.customColor} onColor={(customColor) => change({ customColor })} t={t} />}
      <Switch title={t.lineColors} hint={t.lineColorsHint} on={settings.lineColors} onChange={(lineColors) => change({ lineColors })} />
    </Group>
  );
}

interface TilesProps<T> {
  title: string;
  tiles: { value: T; name: MessageKey; colors: PageColors }[];
  chosen: T;
  onChoose: (value: T) => void;
  t: Messages;
}

/** Each theme in its own colors. React sets them through the CSSOM. */
function Tiles<T extends ReadingSettings["pageTheme"] | PdfTheme>({ title, tiles, chosen, onChoose, t }: TilesProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={title} className="grid grid-cols-3 gap-3 p-3">
      {tiles.map(({ value, name: label, colors }) => (
        <label key={value} className="relative flex cursor-pointer flex-col items-center gap-1.5 text-center text-xs">
          <input type="radio" name={name} className="peer sr-only" checked={value === chosen} onChange={() => onChoose(value)} />
          <span
            aria-hidden="true"
            className="grid h-14 w-full place-items-center rounded-lg border border-foreground/30 font-serif text-xl ring-offset-2 ring-offset-background peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
            style={{ background: colors.background, color: colors.text }}
          >
            Aa
          </span>
          {t[label]}
        </label>
      ))}
    </div>
  );
}

/** Ready-made colors and any other through the system's own picker. */
function ColorPicker({ color, onColor, t }: { color: string; onColor: (color: string) => void; t: Messages }) {
  const name = useId();
  const other = !PRESET_COLORS.includes(color);
  return (
    <div role="radiogroup" aria-label={t.customColor} className="flex flex-wrap items-center gap-2 p-3">
      {PRESET_COLORS.map((preset) => (
        <label key={preset} className="relative cursor-pointer" title={preset}>
          <input type="radio" name={name} className="peer sr-only" aria-label={preset} checked={preset === color} onChange={() => onColor(preset)} />
          <span
            aria-hidden="true"
            className="block size-7 rounded-full border border-foreground/30 ring-offset-2 ring-offset-background peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
            style={{ background: preset }}
          />
        </label>
      ))}
      <label className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs ${other ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"}`}>
        <input
          type="color"
          className="size-7 cursor-pointer rounded-full border border-foreground/30 bg-transparent"
          value={color}
          onChange={(event) => onColor(event.target.value)}
        />
        {t.otherColor}
      </label>
    </div>
  );
}
