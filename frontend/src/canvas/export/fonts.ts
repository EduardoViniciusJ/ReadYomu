import type { Scene } from "./scene";
import { isSerif } from "./svg";

// The fonts of the app, inside the file: the CSP does not let the page read them from the
// app again, so they come as text in the build. Both are under the OFL, which allows it.
const FONTS = [
  { family: "Inter", serif: false, more: false, load: () => import("../../fonts/inter-latin.woff2?inline") },
  { family: "Inter", serif: false, more: true, load: () => import("../../fonts/inter-latin-ext.woff2?inline") },
  { family: "Reading Serif", serif: true, more: false, load: () => import("../../fonts/source-serif-4-latin.woff2?inline") },
  { family: "Reading Serif", serif: true, more: true, load: () => import("../../fonts/source-serif-4-latin-ext.woff2?inline") },
];

/** What the second file of each font has, as in fonts.css. */
const MORE = "U+0100-02BA, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";
const HAS_MORE = /[\u0100-\u02ba\u1d00-\u1dbf\u1e00-\u1eff\u20a0-\u20ab\u20ad-\u20c4\u2113\u2c60-\u2c7f\ua720-\ua7ff]/;

/** Only the ones the board uses. */
export async function fontRules({ items }: Scene): Promise<string> {
  const texts = items.filter((item) => item.kind === "text");
  const used = FONTS.filter(({ serif, more }) => texts.some(({ family, text }) => isSerif(family) === serif && (!more || HAS_MORE.test(text))));
  const rules = used.map(async ({ family, more, load }) => {
    const { default: address } = await load();
    return `@font-face{font-family:"${family}";src:url(${address});font-weight:400 700${more ? `;unicode-range:${MORE}` : ""}}`;
  });
  return (await Promise.all(rules)).join("");
}
