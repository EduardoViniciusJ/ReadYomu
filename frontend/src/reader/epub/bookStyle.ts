import type { PageTheme, ReadingFont, ReadingSettings } from "../../contracts";

/** DESIGN-GUIDELINES, "Temas da página do livro". */
export const PAGE_COLORS: Record<PageTheme, { background: string; text: string; link: string }> = {
  light: { background: "#FFFFFF", text: "#1A1A1A", link: "#1D4ED8" },
  sepia: { background: "#F4ECD8", text: "#5B4636", link: "#1D4ED8" },
  dark: { background: "#020205", text: "#E4E4E7", link: "#93C5FD" },
};

// TODO: Literata and Inter (DESIGN-GUIDELINES), once they ship with the app.
const FONTS: Record<ReadingFont, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'system-ui, "Segoe UI", sans-serif',
};

const CODE = "pre, code, kbd, samp, tt, pre *, code *";

/**
 * The style sheet foliate puts over the book's own. The user's choices win over the
 * publisher's; headings, code and spacing between paragraphs stay as the book has them.
 */
export function bookStyle({ font, fontSize, lineSpacing, pageTheme }: ReadingSettings): string {
  const { background, text, link } = PAGE_COLORS[pageTheme];
  return `
html {
  background: ${background} !important;
  color: ${text};
  color-scheme: ${pageTheme === "dark" ? "dark" : "light"};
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
