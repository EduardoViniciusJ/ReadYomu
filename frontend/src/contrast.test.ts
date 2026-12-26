import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_READING_SETTINGS } from "./dev/sampleBackend";
import { measure, pageColors } from "./reader/epub/pageColors";

// Vitest runs from frontend/.
const css = ["styles", "components"].map((name) => readFileSync(`src/${name}.css`, "utf8")).join("\n");

function tokens(theme: string): Map<string, string> {
  const block = css.split(`:root[data-theme="${theme}"] {`)[1]?.split("}")[0] ?? "";
  const pairs = [...block.matchAll(/--([\w-]+):\s*(#[0-9A-F]{6});/gi)];
  return new Map(pairs.map(([, name = "", hex = ""]) => [name, hex]));
}

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const surfaces = ["background", "card", "popover", "muted"];
const texts = ["foreground", "muted-foreground", "success", "warning", "destructive"];
const fills = ["card", "popover", "accent", "primary", "destructive"];

const pairs = [
  ...texts.flatMap((text) => surfaces.map((surface) => [text, surface] as const)),
  ...["muted-foreground", "foreground"].map((text) => [text, "accent"] as const),
  ...fills.map((fill) => [`${fill}-foreground`, fill] as const),
];

describe.each(["readyomu-dark", "readyomu-light"])("%s contrast (WCAG AA)", (theme) => {
  const colors = tokens(theme);
  const color = (name: string) => colors.get(name) ?? expect.fail(`${name} is missing in ${theme}`);

  it.each(pairs)("%s on %s reads at 4.5:1 or more", (text, background) => {
    expect(contrast(color(text), color(background))).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(["readyomu-dark", "readyomu-light"])("%s marks", (theme) => {
  const colors = tokens(theme);
  const color = (name: string) => colors.get(name) ?? expect.fail(`${name} is missing in ${theme}`);

  // The ring of the focus and the dot of what is ready are not text.
  it.each(["ring", "success-solid"])("shows %s at 3:1 or more", (mark) => {
    for (const surface of surfaces) expect(contrast(color(mark), color(surface)), surface).toBeGreaterThanOrEqual(3);
  });

  it("shows the mark of what is chosen at 3:1 or more, also on the chosen item", () => {
    for (const surface of [...surfaces, "accent"]) expect(contrast(color("brand"), color(surface)), surface).toBeGreaterThanOrEqual(3);
  });
});

describe.each(["readyomu-dark", "readyomu-light"])("%s reading board", (theme) => {
  const colors = tokens(theme);
  const color = (name: string) => colors.get(name) ?? expect.fail(`${name} is missing in ${theme}`);
  /** The tile the board is on. */
  const tile = color("card");

  it("shows the weakest mark at 3:1 or more", () => {
    expect(contrast(color("day-1"), tile)).toBeGreaterThanOrEqual(3);
  });

  it("makes each level stand out more than the one before", () => {
    const strengths = [0, 1, 2, 3, 4].map((level) => contrast(color(`day-${level}`), tile));
    expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    expect(strengths[0]).toBeGreaterThan(1.1);
  });
});

it("reads the title on every drawn cover at 4.5:1 or more", () => {
  const covers = [...css.matchAll(/--paper: (#[0-9A-F]{6}); --ink: (#[0-9A-F]{6});/gi)];
  expect(covers).toHaveLength(10);
  for (const [, paper = "", ink = ""] of covers) expect(contrast(ink, paper), paper).toBeGreaterThanOrEqual(4.5);
});

describe.each(["light", "sepia", "gray", "dark", "contrast"] as const)("highlights on the %s page", (theme) => {
  const rules = (selector: string) => css.split(`${selector} {`).find((part, at) => at > 0 && part.includes("--highlight-opacity")) ?? "";
  // Light and gray paper take the values of white paper.
  const own = theme === "light" || theme === "gray" ? "" : rules(`[data-page-theme="${theme}"]`).split("}")[0];
  const base = rules(":root").split("}")[0];
  const value = (name: string) => new RegExp(`--highlight-${name}: ([^;]+);`).exec(`${own}${base}`)?.[1] ?? expect.fail(name);
  const opacity = Number(value("opacity"));

  /** As the browser paints it over the page: the color covers the text too. */
  const under = (color: string, page: string) => {
    const mixed = [1, 3, 5].map((start) => {
      const [paint, below] = [color, page].map((hex) => Number.parseInt(hex.slice(start, start + 2), 16)) as [number, number];
      const painted = value("blend") === "multiply" ? (paint * below) / 255 : paint;
      return Math.round(painted * opacity + below * (1 - opacity));
    });
    return `#${mixed.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  };

  it.each(["yellow", "green", "blue", "pink", "orange"])("%s keeps the text and the links at 4.5:1, and shows", (name) => {
    const { background, text, link } = pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme: theme });
    const color = value(name);
    expect(contrast(under(color, text), under(color, background))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(under(color, link), under(color, background))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(under(color, background), background)).toBeGreaterThanOrEqual(1.2);
  });
});

it("keeps the text of a dark PDF readable, also under the highlights of the dark page", () => {
  const amount = Number(/\.pdf-inverted \{\s*filter: invert\(([\d.]+)\)/.exec(readFileSync("src/reader/pdf/pdf.css", "utf8"))?.[1]);
  const inverted = (value: number) => Math.round(255 * amount - value * (2 * amount - 1)).toString(16).padStart(2, "0").repeat(3);
  const dark = { ...pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme: "dark" }), background: `#${inverted(255)}`, text: `#${inverted(0)}`, link: `#${inverted(0)}` };
  const { page, under, shows } = measure(dark);
  expect(Math.min(page, under)).toBeGreaterThanOrEqual(4.5);
  expect(shows).toBeGreaterThanOrEqual(1.2);
});

describe("the border of the covers", () => {
  const papers = [...css.matchAll(/--paper: (#[0-9A-F]{6});/gi)].map(([, hex = ""]) => hex);

  it("is one thin line, the same for every cover, with no shadow", () => {
    const rules = [...css.matchAll(/^ *\.cover(?:\[[^\]]*\])? \{([^}]*)\}/gm)].map(([, body = ""]) => body);
    expect(rules).toHaveLength(papers.length + 1);
    expect(rules.filter((body) => /border:|box-shadow/.test(body))).toHaveLength(1);
    expect(rules[0]).toContain("border: 1px solid var(--cover-line);");
    expect(rules[0]).not.toContain("box-shadow");
  });

  it.each(["readyomu-dark", "readyomu-light"])("shows the edge of every cover in %s", (theme) => {
    const colors = tokens(theme);
    const line = colors.get("cover-line") ?? expect.fail("cover-line is missing");
    const shelf = colors.get("background") ?? expect.fail("background is missing");
    expect(line.slice(1, 3) === line.slice(3, 5) && line.slice(3, 5) === line.slice(5)).toBe(true);
    // The line or the paper itself stands out from the shelf.
    for (const paper of papers) expect(Math.max(contrast(line, shelf), contrast(paper, shelf))).toBeGreaterThanOrEqual(1.8);
  });
});

it("measures the WCAG reference values", () => {
  expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
});
