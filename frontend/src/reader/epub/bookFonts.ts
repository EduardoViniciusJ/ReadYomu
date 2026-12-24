import interLatin from "../../fonts/inter-latin.woff2?url";
import interLatinExt from "../../fonts/inter-latin-ext.woff2?url";
import sourceSerifItalicLatin from "../../fonts/source-serif-4-italic-latin.woff2?url";
import sourceSerifItalicLatinExt from "../../fonts/source-serif-4-italic-latin-ext.woff2?url";
import sourceSerifLatin from "../../fonts/source-serif-4-latin.woff2?url";
import sourceSerifLatinExt from "../../fonts/source-serif-4-latin-ext.woff2?url";

const LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";

/** Not the names of the fonts, which the book may use for files of its own. */
export const SERIF = "ReadYomu Serif";
export const SANS = "ReadYomu Sans";

/** The page of the book is a `blob:`, where only a whole address leads to the app's files. */
function face(family: string, style: "normal" | "italic", file: string, range: string): string {
  const url = new URL(file, location.href).href;
  return `@font-face { font-family: "${family}"; font-style: ${style}; font-weight: 400 700; src: url("${url}") format("woff2"); unicode-range: ${range}; }`;
}

/** The reading fonts, for the style sheet of the book. */
export function bookFonts(): string {
  return [
    face(SERIF, "normal", sourceSerifLatinExt, LATIN_EXT),
    face(SERIF, "normal", sourceSerifLatin, LATIN),
    face(SERIF, "italic", sourceSerifItalicLatinExt, LATIN_EXT),
    face(SERIF, "italic", sourceSerifItalicLatin, LATIN),
    face(SANS, "normal", interLatinExt, LATIN_EXT),
    face(SANS, "normal", interLatin, LATIN),
  ].join("\n");
}
