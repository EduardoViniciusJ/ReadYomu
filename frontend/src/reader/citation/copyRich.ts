import type { Styled } from "../../contracts";

/** Puts the text on the clipboard twice: rich for an editor that keeps the format, plain for the rest. */
export function copyRich({ html, text }: Styled): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard.write) return navigator.clipboard.writeText(text);
  const item = new ClipboardItem({
    "text/html": new Blob([html], { type: "text/html" }),
    "text/plain": new Blob([text], { type: "text/plain" }),
  });
  return navigator.clipboard.write([item]);
}
