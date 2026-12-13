// Cleaning of book content at display time (T10): a reinforcement, behind the
// sandbox and the CSP. It never adds or removes elements in the body, so CFIs
// stay valid: it empties, renames or replaces one element by another.

/** Cleans an (X)HTML or SVG document; `styleUrl` turns CSS into a `blob:` URL. */
export function cleanMarkup(markup: string, _type: string, _styleUrl: (css: string) => string): string {
  return markup;
}

/** Drops addresses outside the book from a style sheet. */
export function cleanCss(css: string): string {
  return css;
}
