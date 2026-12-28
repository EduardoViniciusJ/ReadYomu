import { useLayoutEffect, useSyncExternalStore } from "react";
import type { ShownTheme, UiLanguage, UiTheme } from "./contracts";

const DARK = "(prefers-color-scheme: dark)";

const followSystem = (onChange: () => void) => {
  const dark = matchMedia(DARK);
  dark.addEventListener("change", onChange);
  return () => dark.removeEventListener("change", onChange);
};
const followNothing = () => () => {};

/** The theme on the screen: `system` is light or dark, and changes with it. */
export function useShownTheme(theme: UiTheme | undefined): ShownTheme | undefined {
  const system = theme === "system";
  const dark = useSyncExternalStore(system ? followSystem : followNothing, () => system && matchMedia(DARK).matches);
  return theme === "system" ? (dark ? "dark" : "light") : theme;
}

/** The `data-theme` of each theme in styles.css. */
export const attributeOf = (theme: ShownTheme) => `readyomu-${theme === "readyomu" ? "navy" : theme}`;

/** Puts theme and language on `<html>` before the first paint. The CSP blocks
    inline styles, so the theme is only an attribute. */
export function useDocumentAppearance(language: UiLanguage, theme: ShownTheme | undefined, terminalFontSize?: number) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = language;
    if (theme) root.dataset.theme = attributeOf(theme);
  }, [language, theme]);
  // The terminals live outside React and watch `<html>`, as they do for the theme.
  useLayoutEffect(() => {
    if (terminalFontSize) document.documentElement.dataset.terminalFont = String(terminalFontSize);
  }, [terminalFontSize]);
}
