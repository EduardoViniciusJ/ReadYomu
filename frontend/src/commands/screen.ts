import { createContext, type MutableRefObject, useContext, useEffect } from "react";
import type { TocItem } from "../reader/types";

/** What the screen under the palette can do. */
export type Screen =
  | {
      kind: "reader";
      /** Empty while the book opens. */
      toc: TocItem[];
      goTo(href: string): void;
      /** Shows the search panel; with a query, searches it. */
      search(query: string): void;
      openTab(tab: "notes" | "ai"): void;
    }
  | { kind: "library"; openSettings(): void };

export const ScreenContext = createContext<MutableRefObject<Screen | null> | null>(null);

/** The screen tells the palette what it can do, while it shows. Outside the app, nothing happens. */
export function useScreenCommands(screen: Screen) {
  const current = useContext(ScreenContext);
  useEffect(() => {
    if (!current) return;
    current.current = screen;
    return () => {
      current.current = null;
    };
  });
}
