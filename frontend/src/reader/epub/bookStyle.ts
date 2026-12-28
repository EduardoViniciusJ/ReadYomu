import type { ReadingFont, ReadingSettings } from "../../contracts";
import { bookFonts, SANS, SERIF } from "./bookFonts";
import { lineColors } from "./lineColors";
import { lineHighlight } from "./linePaint";
import { type PageColors, pageColors } from "./pageColors";
import { clearOfBars } from "./columns";

const FONTS: Record<Exclude<ReadingFont, "book">, string> = {
  serif: `"${SERIF}", Georgia, "Times New Roman", serif`,
  sans: `"${SANS}", system-ui, "Segoe UI", sans-serif`,
};

const CODE = "pre, code, kbd, samp, tt, pre *, code *";

/**
 * The style sheet foliate puts over the book's own. The user's choices win over the
 * publisher's; headings, code and spacing between paragraphs stay as the book has them.
 * Scrolling, the margin is inside the page; under the bars, it clears them at both ends.
 */
export function bookStyle(settings: ReadingSettings, underBars = false): string {
  const { font, fontSize, lineSpacing, pageTheme, textFlow, pageMargin } = settings;
  const page = pageColors(settings);
  const { background, text, link, dark } = page;
  return `
${bookFonts()}
html {
  background: ${background} !important;
  color: ${text};
  color-scheme: ${dark ? "dark" : "light"};
  font-size: ${fontSize}px !important;
}
body {
  background: transparent !important;
  font-size: 100% !important;
  line-height: ${lineSpacing / 100} !important;
}
${font === "book" ? "" : typeface(FONTS[font], settings.fontWeight)}
${textFlow === "scroll" ? `body { box-sizing: content-box !important; padding: ${underBars ? clearOfBars(pageMargin) : pageMargin}px ${pageMargin}px !important; }` : ""}
p, li, dd, dt, blockquote, div { line-height: ${lineSpacing / 100} !important; }
::highlight(search) { background-color: #F5D90A; color: #09090B; }
::highlight(reading) { background-color: rgb(128 128 128 / 0.3); text-decoration: underline; }
${settings.lineColors ? gradient(page) : ""}
${pageTheme === "light" ? "" : recolor(text, link)}`;
}

/** Bold stays bold: only the text around it changes. */
function typeface(family: string, weight: number): string {
  return `
body { font-family: ${family} !important; font-weight: ${weight} !important; }
body *:not(${CODE}) { font-family: inherit !important; }`;
}

const gradient = (page: PageColors) => lineColors(page).map((color, step) => `::highlight(${lineHighlight(step)}) { color: ${color}; }`).join("\n");

/** The book was made for white paper, so its own colors would be unreadable here. */
function recolor(text: string, link: string): string {
  return `
body, body * { color: ${text} !important; background-color: transparent !important; border-color: currentColor !important; }
a[href], a[href] * { color: ${link} !important; }`;
}
