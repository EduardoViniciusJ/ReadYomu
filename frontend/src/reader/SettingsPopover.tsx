import * as Popover from "@radix-ui/react-popover";
import { type ReactNode, useEffect, useState } from "react";
import type { BookFormat, PageTheme, ReadingFont, ReadingSettings } from "../contracts";
import type { Messages } from "../i18n";
import { SettingsIcon } from "./icons";
import { MAX_ZOOM, MIN_ZOOM, nextZoom } from "./pdf/layout";

interface SettingsPopoverProps {
  format: BookFormat;
  settings: ReadingSettings;
  onSettings: (next: ReadingSettings) => void;
  t: Messages;
}

/** The "Aa" button. The text settings are for EPUB and TXT; a PDF only has the zoom (PRD F3). */
export function SettingsPopover({ format, settings, onSettings, t }: SettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  useCloseOnBlur(open, setOpen);
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
      <Popover.Trigger asChild>
        <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={t.readingSettings} title={t.readingSettings}>
          <SettingsIcon />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={t.readingSettings}
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="z-10 flex w-80 flex-col gap-4 rounded-box border border-base-300 bg-base-200 p-4 text-sm text-base-content shadow-lg"
        >
          {format === "pdf" ? (
            <ZoomSetting settings={settings} onSettings={onSettings} t={t} />
          ) : (
            <TextSettings settings={settings} onSettings={onSettings} t={t} />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A click on the book lands in its iframe, where Radix cannot see it; the window loses the focus. */
function useCloseOnBlur(open: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [open, setOpen]);
}

type SettingsProps = Omit<SettingsPopoverProps, "format">;

function ZoomSetting({ settings, onSettings, t }: SettingsProps) {
  const scale = settings.pdfZoom / 100;
  const step = (direction: 1 | -1) => onSettings({ ...settings, pdfZoom: Math.round(nextZoom(scale, direction) * 100) });
  return <Stepper label={t.zoom} value={`${settings.pdfZoom}%`} atLeast={scale <= MIN_ZOOM} atMost={scale >= MAX_ZOOM} onStep={step} t={t} />;
}

/** The limits are Rust's (crates/domain/src/reading.rs). */
const RANGES = {
  fontSize: { least: 14, most: 32, step: 1 },
  lineSpacing: { least: 120, most: 220, step: 10 },
  columnWidth: { least: 480, most: 960, step: 40 },
} as const;

function TextSettings({ settings, onSettings, t }: SettingsProps) {
  const fonts: Record<ReadingFont, string> = { serif: t.fontSerif, sans: t.fontSans };
  const themes: Record<PageTheme, string> = { light: t.themeLight, sepia: t.pageSepia, dark: t.themeDark };
  const stepper = (field: keyof typeof RANGES, label: string, value: string) => {
    const { least, most, step } = RANGES[field];
    const move = (direction: 1 | -1) =>
      onSettings({ ...settings, [field]: Math.min(Math.max(settings[field] + direction * step, least), most) });
    return <Stepper label={label} value={value} atLeast={settings[field] <= least} atMost={settings[field] >= most} onStep={move} t={t} />;
  };
  return (
    <>
      <Options label={t.font} options={fonts} chosen={settings.font} onChoose={(font) => onSettings({ ...settings, font })} />
      {stepper("fontSize", t.fontSize, `${settings.fontSize} px`)}
      {stepper("lineSpacing", t.lineSpacing, `${settings.lineSpacing}%`)}
      {stepper("columnWidth", t.columnWidth, `${settings.columnWidth} px`)}
      <Options label={t.pageTheme} options={themes} chosen={settings.pageTheme} onChoose={(pageTheme) => onSettings({ ...settings, pageTheme })} />
    </>
  );
}

interface OptionsProps<T extends string> {
  label: string;
  options: Record<T, string>;
  chosen: T;
  onChoose: (value: T) => void;
}

function Options<T extends string>({ label, options, chosen, onChoose }: OptionsProps<T>) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-muted">{label}</legend>
      <div className="join">
        {(Object.entries(options) as [T, string][]).map(([value, name]) => (
          <input
            key={value}
            type="radio"
            name={label}
            className="btn join-item btn-sm flex-1"
            aria-label={name}
            checked={value === chosen}
            onChange={() => onChoose(value)}
          />
        ))}
      </div>
    </fieldset>
  );
}

interface StepperProps {
  label: string;
  value: string;
  atLeast: boolean;
  atMost: boolean;
  onStep: (direction: 1 | -1) => void;
  t: Messages;
}

function Stepper({ label, value, atLeast, atMost, onStep, t }: StepperProps) {
  const button = (direction: 1 | -1, name: string, disabled: boolean, sign: ReactNode) => (
    <button type="button" className="btn btn-square btn-sm" aria-label={`${name}: ${label}`} disabled={disabled} onClick={() => onStep(direction)}>
      {sign}
    </button>
  );
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className="flex-1 text-muted">{label}</span>
      {button(-1, t.decrease, atLeast, "−")}
      <output className="w-16 text-center tabular-nums">{value}</output>
      {button(1, t.increase, atMost, "+")}
    </div>
  );
}
