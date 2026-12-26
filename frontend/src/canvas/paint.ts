import type { CSSProperties } from "react";
import type { CanvasColor, HexColor, HighlightColor } from "../contracts";
import type { MessageKey } from "../i18n";
import { COLORS } from "../reader/annotations/colors";
import { contrast, HIGHLIGHTS, MIN_CONTRAST } from "../reader/epub/pageColors";

// The colors the user picks, the same in both themes, and what must stay readable on them.

/** Six in a row: strong, strong, soft and dark. */
export const PALETTE: { color: CanvasColor; name: MessageKey }[] = [
  ...COLORS,
  { color: "#f87171", name: "colorRed" },
  { color: "#a78bfa", name: "colorPurple" },
  { color: "#2dd4bf", name: "colorTeal" },
  { color: "#a3e635", name: "colorLime" },
  { color: "#b08968", name: "colorBrown" },
  { color: "#a1a1aa", name: "colorGray" },
  { color: "#ffffff", name: "colorWhite" },
  { color: "#f4ecd8", name: "colorCream" },
  { color: "#d7ecd9", name: "colorLightGreen" },
  { color: "#dbe7f0", name: "colorLightBlue" },
  { color: "#f5e1e1", name: "colorLightPink" },
  { color: "#e4d9f5", name: "colorLilac" },
  { color: "#e4e4e7", name: "colorLightGray" },
  { color: "#3a2e2a", name: "colorDarkBrown" },
  { color: "#1f3a2e", name: "colorDarkGreen" },
  { color: "#1e2a3b", name: "colorDarkBlue" },
  { color: "#4a1f30", name: "colorWine" },
  { color: "#3b2a5c", name: "colorDarkPurple" },
  { color: "#1c1c1e", name: "colorBlack" },
];

/** `#rrggbb` in small letters, as Rust keeps it. The `#` may be missing in what the user types. */
export function parseHex(text: string): HexColor | null {
  const digits = /^#?([0-9a-f]{6})$/i.exec(text.trim())?.[1];
  return digits ? `#${digits.toLowerCase()}` : null;
}

export const hexOf = (color: CanvasColor): HexColor => parseHex(color) ?? (HIGHLIGHTS[color as HighlightColor].toLowerCase() as HexColor);

export type ThemeColor = "--color-base-100" | "--color-base-200";

/**
 * Where the system's picker starts when there is no color to show: the one on screen, a step
 * of blue away. The picker says nothing when its own first color is chosen, and that very
 * color, white on a white card, must be possible to choose.
 */
export function besideThemeColor(name: ThemeColor): HexColor {
  const text = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  // The build may shorten #ffffff.
  const shown = parseHex(text.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3")) ?? "#808080";
  const blue = Number.parseInt(shown.slice(5), 16);
  return `#${shown.slice(1, 5)}${(blue === 0 ? 1 : blue - 1).toString(16).padStart(2, "0")}`;
}

/** Dark or light, whichever reads better; pure black or white where the softer ones would not do. */
export function inkOn(paper: string): string {
  const best = (dark: string, light: string) => (contrast(dark, paper) >= contrast(light, paper) ? dark : light);
  const soft = best("#1a1a1a", "#f4f4f5");
  return contrast(soft, paper) >= MIN_CONTRAST ? soft : best("#000000", "#ffffff");
}

/** For what matters less, while it can still be read. */
export function mutedInkOn(paper: string): string {
  const ink = inkOn(paper);
  const muted = mix(ink, paper, 0.78);
  return contrast(muted, paper) >= MIN_CONTRAST ? muted : ink;
}

/** `share` of the first color over the second. */
export function mix(over: string, under: string, share: number): string {
  const channel = (color: string, at: number) => Number.parseInt(color.slice(at, at + 2), 16);
  const mixed = [1, 3, 5].map((at) => Math.round(channel(over, at) * share + channel(under, at) * (1 - share)));
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

type Variables = CSSProperties & Record<`--${string}`, string>;

/** Read by `.canvas-paint`. The rest is what the texts inside already use. */
const paint = (paper: string, line: string): Variables => ({
  "--paper": paper,
  "--ink": inkOn(paper),
  "--line": line,
  "--text-secondary": mutedInkOn(paper),
  "--color-warning": inkOn(paper),
  "--color-accent": inkOn(paper),
});

/** The whole card in its color. */
export function cardPaint(color: CanvasColor | null | undefined): Variables | undefined {
  if (!color) return undefined;
  const paper = hexOf(color);
  return paint(paper, mix(inkOn(paper), paper, 0.25));
}

/** How much of its color a group has: the cards and the arrows on it still stand out. */
export const GROUP_SHARE = 0.3;

/** A group lets the board through, whatever the color of each. */
export function groupPaint(color: CanvasColor | null, background: HexColor | undefined): Variables | undefined {
  if (background) {
    const over = color ? hexOf(color) : inkOn(background);
    return paint(mix(over, background, color ? GROUP_SHARE : 0.1), color ? over : mix(over, background, 0.25));
  }
  if (!color) return undefined;
  // Over the board of the theme, its own text reads on any color this weak.
  return {
    "--paper": `color-mix(in srgb, ${hexOf(color)} ${GROUP_SHARE * 100}%, var(--color-base-200))`,
    "--ink": "var(--color-base-content)",
    "--line": hexOf(color),
    "--text-secondary": "var(--color-base-content)",
  };
}

/** The board, its grid and its arrows. */
export function boardPaint(background: HexColor | undefined): Variables | undefined {
  if (!background) return undefined;
  const ink = inkOn(background);
  return {
    "--xy-background-color": background,
    "--xy-background-pattern-color": mix(ink, background, 0.25),
    "--xy-edge-stroke": mutedInkOn(background),
    "--mark": ink,
  };
}
