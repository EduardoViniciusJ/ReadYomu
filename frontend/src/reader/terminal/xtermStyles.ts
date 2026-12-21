/** The import that `rewriteXtermStyles` adds; the Vite plugin resolves it to `adoptedStyle.ts`. */
export const ADOPTED_STYLE_MODULE = "\0readyomu-adopted-style";

const STYLE_ELEMENT = /([\w$.]+)\.createElement\("style"\)/g;
const STYLE_ATTRIBUTE = /(\w+)\.setAttribute\("style",`\$\{\1\.getAttribute\("style"\)\|\|""\}\$\{(\w+)\};`\)/g;
/** What `@xterm/xterm` 6.0.0 has. Any other number means a new version to check. */
const EXPECTED = { elements: 3, attributes: 1 };

/**
 * Takes the inline styles out of the terminal library (`lib/xterm.mjs`):
 * `<style>` elements become adopted stylesheets and the `style` attribute
 * becomes `element.style`, both outside the reach of the CSP. Throws when the
 * code is not the one expected, so a new version never slips through.
 */
export function rewriteXtermStyles(code: string): string {
  const elements = code.match(STYLE_ELEMENT)?.length ?? 0;
  const attributes = code.match(STYLE_ATTRIBUTE)?.length ?? 0;
  if (elements !== EXPECTED.elements || attributes !== EXPECTED.attributes) {
    throw new Error(
      `@xterm/xterm changed: ${elements} <style> elements and ${attributes} style attributes ` +
        `(expected ${EXPECTED.elements} and ${EXPECTED.attributes}). Check xtermStyles.ts.`,
    );
  }
  const rewritten = code
    .replace(STYLE_ELEMENT, "__readyomuAdoptedStyle($1)")
    .replace(STYLE_ATTRIBUTE, '$1.style.cssText+=$2+";"');
  if (/createElement\(["']style["']\)|setAttribute\(["']style["']|innerHTML/.test(rewritten)) {
    throw new Error("@xterm/xterm still writes inline styles. Check xtermStyles.ts.");
  }
  return `import { adoptedStyle as __readyomuAdoptedStyle } from ${JSON.stringify(ADOPTED_STYLE_MODULE)};\n${rewritten}`;
}
