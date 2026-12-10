import { useLayoutEffect } from "react";
import type { UiLanguage, UiTheme } from "./contracts";

/** Puts theme and language on `<html>` before the first paint. The CSP blocks
    inline styles, so the theme is only an attribute. */
export function useDocumentAppearance(language: UiLanguage, theme: UiTheme | undefined) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = language;
    if (theme) root.dataset.theme = `readyomu-${theme}`;
  }, [language, theme]);
}
