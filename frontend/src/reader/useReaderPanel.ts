import { type RefObject, useRef, useState } from "react";
import type { SideTab } from "./PanelStrip";
import type { BookViewControls } from "./types";

/** What shows in the place of the side panel. */
export type Panel = "toc" | "search" | "settings";

/** Which panel is open beside the book, and what the ones that cover it for a moment give back. */
export function useReaderPanel(controls: RefObject<BookViewControls | null>) {
  const [open, setOpen] = useState<Panel | null>(null);
  const [tab, setTab] = useState<SideTab>("toc");
  // What the command palette asked to search; a new number searches again.
  const [asked, setAsked] = useState({ query: "", turn: 0 });
  // "Aa" covers the panel for a moment: closing it brings that one back.
  const underSettings = useRef<Panel | null>(null);

  const show = (next: Panel | null) => {
    if (open === "search") controls.current?.clearMark();
    // The palette's query is searched once: the panel opens empty the next time.
    if (next !== "search") setAsked(({ turn }) => ({ query: "", turn }));
    setOpen(next);
  };
  return {
    open,
    show,
    tab,
    setTab,
    asked,
    openTab: (next: SideTab) => {
      show("toc");
      setTab(next);
    },
    search: (query: string) => {
      if (query) setAsked((last) => ({ query, turn: last.turn + 1 }));
      show("search");
    },
    toggleSettings: () => {
      if (open === "settings") return show(underSettings.current);
      underSettings.current = open;
      show("settings");
    },
  };
}
