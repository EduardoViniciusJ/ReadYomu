import type { ReadingFont, ReadingSettings } from "../../contracts";
import { bookFonts, SANS, SERIF } from "./bookFonts";
import { pageColors } from "./pageColors";

const FONTS: Record<ReadingFont, string> = {
  serif: `"${SERIF}", Georgia, "Times New Roman", serif`,
  sans: `"${SANS}", system-ui, "Segoe UI", sans-serif`,
};

const CODE = "pre, code, kbd, samp, tt, pre *, code *";

/**
 * The style sheet foliate puts over the book's own. The user's choices win over the
 * publisher's; headings, code and spacing between paragraphs stay as the book has them.
 */
export function bookStyle(settings: ReadingSettings): string {
  const { font, fontSize, lineSpacing, pageTheme } = settings;
  const { background, text, link, dark } = pageColors(settings);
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
  font-family: ${FONTS[font]} !important;
  line-height: ${lineSpacing / 100} !important;
}
body *:not(${CODE}) { font-family: inherit !important; }
p, li, dd, dt, blockquote, div { line-height: ${lineSpacing / 100} !important; }
::highlight(search) { background-color: #F5D90A; color: #09090B; }
${pageTheme === "light" ? "" : recolor(text, link)}`;
}

/** The book was made for white paper, so its own colors would be unreadable here. */
function recolor(text: string, link: string): string {
  return `
body, body * { color: ${text} !important; background-color: transparent !important; border-color: currentColor !important; }
a[href], a[href] * { color: ${link} !important; }`;
}
