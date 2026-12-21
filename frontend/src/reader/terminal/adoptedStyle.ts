/**
 * The terminal library writes its styles in `<style>` elements and in `style`
 * attributes, which the app's CSP (`style-src` without inline styles) blocks.
 * At build time, `xtermStyles.ts` makes it call this instead: the same text goes
 * into a stylesheet built by script, which the CSP does not restrict.
 */

/** False on an old web engine; there the terminal does not show. */
export function canAdoptStyles(document: Document): boolean {
  return "adoptedStyleSheets" in document && typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype;
}

/**
 * Stands in for a `<style>` element: an empty `<template>`, which the library
 * adds and removes as before, while its text lives in an adopted stylesheet.
 */
export function adoptedStyle(document: Document): HTMLElement {
  const sheet = new CSSStyleSheet();
  const holder = document.createElement("template");
  let text = "";
  Object.defineProperty(holder, "textContent", {
    configurable: true,
    get: () => text,
    set: (value: string | null) => {
      text = value ?? "";
      sheet.replaceSync(text);
      if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    },
  });
  holder.remove = () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((adopted) => adopted !== sheet);
    Element.prototype.remove.call(holder);
  };
  return holder;
}
