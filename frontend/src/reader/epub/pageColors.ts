import type { HighlightColor, ReadingSettings } from "../../contracts";

/** What the page of an EPUB or TXT looks like with the chosen color. */
export interface PageColors {
  background: string;
  text: string;
  link: string;
  /** Light text on a dark page. */
  dark: boolean;
  /** How highlights are drawn: the text under them must stay readable. */
  highlightOpacity: number;
  /** As in styles.css: a highlight darkens a light page and lies over a dark one. */
  highlightBlend: "multiply" | "normal";
}

/** WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;

/** DESIGN-GUIDELINES, "Temas da página do livro". */
const THEMES = {
  light: { background: "#FFFFFF", text: "#1A1A1A", link: "#1D4ED8", dark: false, highlightOpacity: 0.6, highlightBlend: "multiply" },
  sepia: { background: "#F4ECD8", text: "#5B4636", link: "#1D4ED8", dark: false, highlightOpacity: 0.5, highlightBlend: "multiply" },
  gray: { background: "#D9D9D9", text: "#1A1A1A", link: "#1E3A8A", dark: false, highlightOpacity: 0.6, highlightBlend: "multiply" },
  dark: { background: "#020205", text: "#E4E4E7", link: "#93C5FD", dark: true, highlightOpacity: 0.35, highlightBlend: "normal" },
  contrast: { background: "#000000", text: "#FFFFFF", link: "#FFE14D", dark: true, highlightOpacity: 0.4, highlightBlend: "normal" },
} as const;

/** The highlight colors of a light page, as in styles.css. */
export const HIGHLIGHTS: Record<HighlightColor, string> = {
  yellow: "#F5D90A",
  green: "#4ADE80",
  blue: "#60A5FA",
  pink: "#F472B6",
  orange: "#FB923C",
};

/** Ready-made page colors for "custom". */
export const PRESET_COLORS = ["#fbf6ea", "#efe4d0", "#e6e3dd", "#dbe7f0", "#ece3f3", "#f5e1e1", "#2e2f36", "#1e2a3b", "#3a2e2a"];

export function pageColors({ pageTheme, customColor }: ReadingSettings): PageColors {
  return pageTheme === "custom" ? customPage(customColor) : THEMES[pageTheme];
}

/**
 * The text is dark or light, whichever reads better on the color, and the highlights, drawn
 * over the text too (contrast.test.ts measures styles.css the same way), must leave it
 * readable and still show. The first try that does it all wins: the softer text before pure
 * black or white, blue links before links in the color of the text, the stronger highlight
 * before the weaker one. On some mid colors nothing does it all: then the text on the page
 * comes first, the text under a highlight second, and the highlight shows as much as it can.
 */
export function customPage(background: string): PageColors {
  let best: { page: PageColors; score: Score } | null = null;
  for (const [darkText, lightText] of TEXTS) {
    const dark = contrast(lightText, background) > contrast(darkText, background);
    const text = dark ? lightText : darkText;
    const blends = dark ? (["normal", "multiply"] as const) : (["multiply", "normal"] as const);
    for (const link of [dark ? "#93C5FD" : "#1D4ED8", text])
      for (const highlightBlend of blends)
        for (let percent = dark ? 35 : 60; percent >= MIN_OPACITY_PERCENT; percent -= 5) {
          const page = { background, text, link, dark, highlightBlend, highlightOpacity: percent / 100 };
          const score = measure(page);
          if (passes(score)) return page;
          if (!best || better(score, best.score)) best = { page, score };
        }
  }
  return (best as NonNullable<typeof best>).page;
}

const TEXTS = [
  ["#1A1A1A", "#F4F4F5"],
  ["#000000", "#FFFFFF"],
] as const;

/** Weaker than this, a highlight would hardly show on any color. */
const MIN_OPACITY_PERCENT = 15;

/** A highlight must show on the page, if only a little. */
export const MIN_HIGHLIGHT_CONTRAST = 1.2;

/** The weakest contrasts: text and links on the page, and under a highlight; a highlight on the page. */
export interface Score {
  page: number;
  under: number;
  shows: number;
}

const passes = ({ page, under, shows }: Score) => page >= MIN_CONTRAST && under >= MIN_CONTRAST && shows >= MIN_HIGHLIGHT_CONTRAST;

function better(score: Score, than: Score): boolean {
  for (const key of ["page", "under"] as const) {
    const ok = score[key] >= MIN_CONTRAST;
    if (ok !== than[key] >= MIN_CONTRAST) return ok;
    if (!ok) return score[key] > than[key];
  }
  return score.shows > than.shows;
}

/** The text and the links reach the minimum, on the page and under every highlight, and every highlight shows. */
export function readable(page: PageColors): boolean {
  return passes(measure(page));
}

export function measure(colors: PageColors): Score {
  const { background, text, link } = colors;
  const score = { page: Math.min(contrast(text, background), contrast(link, background)), under: Infinity, shows: Infinity };
  for (const color of Object.values(HIGHLIGHTS)) {
    const under = highlighted(colors, color, background);
    score.under = Math.min(score.under, contrast(highlighted(colors, color, text), under), contrast(highlighted(colors, color, link), under));
    score.shows = Math.min(score.shows, contrast(under, background));
  }
  return score;
}

/** What `below` turns into under a highlight, mixed as the browser does. */
export function highlighted({ highlightBlend, highlightOpacity: alpha }: PageColors, color: string, below: string): string {
  const page = channels(below);
  const paint = channels(color);
  const mixed = page.map((under, index) => {
    const over = paint[index] ?? 0;
    const blended = highlightBlend === "normal" ? over : (under * over) / 255;
    return Math.round(under * (1 - alpha) + blended * alpha);
  });
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/** The red of the letter that guides the eye, or the color of the text where no red reads well. */
export function guideColor(page: PageColors): string {
  const reds = page.dark ? ["#F87171", "#FCA5A5"] : ["#DC2626", "#B91C1C", "#991B1B"];
  return reds.find((red) => contrast(red, page.background) >= MIN_CONTRAST) ?? page.text;
}

/** Between two colors: 0 is the first, 1 the second. */
export function mix(from: string, to: string, part: number): string {
  const [start, end] = [channels(from), channels(to)];
  return `#${start.map((value, index) => Math.round(value * (1 - part) + (end[index] ?? 0) * part).toString(16).padStart(2, "0")).join("")}`;
}

/** How much closer to the color of the text each try is. */
const TONE_STEP = 0.05;

/** The color itself or, where it reads badly on the page, the closest tone to it that reads well. */
export function readableTone(color: string, { text, background }: PageColors): string {
  for (let part = 0; part < 1; part += TONE_STEP) {
    const tone = part === 0 ? color : mix(color, text, part);
    if (contrast(tone, background) >= MIN_CONTRAST) return tone;
  }
  return text;
}

/** WCAG contrast ratio, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = channels(color).map((value) => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function channels(color: string): number[] {
  return [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16) || 0);
}
