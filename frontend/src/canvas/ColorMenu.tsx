import * as Popover from "@radix-ui/react-popover";
import { type ReactNode, useRef, useState } from "react";
import type { CanvasColor } from "../contracts";
import type { Messages } from "../i18n";
import { PipetteIcon } from "./icons";
import { besideThemeColor, hexOf, PALETTE, parseHex, type ThemeColor } from "./paint";

interface ColorMenuProps {
  name: string;
  Icon: () => ReactNode;
  /** Null: none of its own. `undefined`: the selected cards do not have the same. */
  color: CanvasColor | null | undefined;
  /** What shows without a color. */
  themeColor: ThemeColor;
  /** What choosing none is called. */
  noneName: string;
  /** `mark`: the many colors of one drag in the picker are one step to undo. */
  onColor: (color: CanvasColor | null, mark?: string) => void;
  t: Messages;
}

/** A button that shows the color, with ready-made ones and any other. */
export function ColorMenu({ name, Icon, color, ...choices }: ColorMenuProps) {
  return (
    <Popover.Root>
      <Popover.Trigger className="btn btn-ghost btn-sm btn-square relative" aria-label={name} title={name}>
        <Icon />
        {color && <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0.5 h-1 rounded-full border border-base-content/25" style={{ background: hexOf(color) }} />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={name}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-20 w-64 animate-born rounded-box border border-control bg-base-100 p-3 text-sm text-base-content"
          // The keys here are not the board's nor the reader's: Delete would remove the card.
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Choices name={name} color={color} {...choices} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Choices({ name, color, themeColor, noneName, onColor, t }: Omit<ColorMenuProps, "Icon">) {
  // One for each drag in the picker and each visit to the field: each is undone by itself.
  const mark = useRef("");
  const startStep = () => {
    mark.current = crypto.randomUUID();
  };
  const hex = color ? hexOf(color) : null;
  const other = hex !== null && !PALETTE.some((ready) => hexOf(ready.color) === hex);
  const onHex = (text: string) => {
    const parsed = parseHex(text);
    if (parsed && parsed !== hex) onColor(parsed, mark.current);
  };
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-3">
      <div className="grid grid-cols-6 justify-items-center gap-2">
        {PALETTE.map((ready) => (
          <button
            key={ready.name}
            type="button"
            aria-label={t[ready.name]}
            title={t[ready.name]}
            aria-pressed={hexOf(ready.color) === hex}
            className="swatch"
            style={{ background: hexOf(ready.color) }}
            onClick={() => onColor(ready.color)}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        {/* The system's own picker opens from the input, which covers the whole button. */}
        <label className={`btn btn-sm relative min-w-0 flex-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${other ? "btn-chosen" : ""}`}>
          <PipetteIcon />
          {t.anyColor}
          <input
            type="color"
            aria-label={t.anyColor}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={hex ?? besideThemeColor(themeColor)}
            onPointerDown={startStep}
            onFocus={startStep}
            onChange={(event) => onHex(event.target.value)}
          />
        </label>
        <HexField hex={hex} onStart={startStep} onHex={onHex} t={t} />
      </div>
      <button type="button" aria-pressed={color === null} className={`btn btn-ghost btn-sm ${color === null ? "btn-chosen" : ""}`} onClick={() => onColor(null)}>
        {noneName}
      </button>
    </div>
  );
}

/** The color changes as soon as what is typed is one. */
function HexField({ hex, onStart, onHex, t }: { hex: string | null; onStart: () => void; onHex: (text: string) => void; t: Messages }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      aria-label={t.hexColor}
      title={t.hexColor}
      placeholder="#1e2a3b"
      maxLength={7}
      spellCheck={false}
      autoComplete="off"
      aria-invalid={Boolean(draft) && !parseHex(draft ?? "")}
      className="input input-sm w-24 font-mono"
      value={draft ?? hex ?? ""}
      onChange={(event) => {
        setDraft(event.target.value);
        onHex(event.target.value);
      }}
      onFocus={onStart}
      onBlur={() => setDraft(null)}
    />
  );
}
