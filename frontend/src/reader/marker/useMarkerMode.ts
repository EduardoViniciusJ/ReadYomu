import { type RefObject, useEffect, useRef, useState } from "react";
import { COLORS, lastColor, rememberColor } from "../annotations/colors";
import type { Annotations } from "../annotations/useAnnotations";
import type { BookSelection, BookViewControls } from "../types";
import { typing } from "../useShortcuts";

interface Options {
  annotations: Annotations;
  controls: RefObject<BookViewControls | null>;
  /** A note is being written: nothing is painted under it. */
  writing: boolean;
  /** Takes away the menu of the selection. */
  dismiss: () => void;
  /** Something over the book has keys of its own, such as the menu of a selection. */
  blocked: boolean;
}

/** With the mode on, the text the user selects is highlighted at once, in the last color. */
export function useMarkerMode({ annotations, controls, writing, dismiss, blocked }: Options) {
  const [on, setOn] = useState(false);
  /** Gestures already painted: the view tells the same selection again, on a scroll too. */
  const tried = useRef(new WeakSet<() => boolean>());
  useColorKeys(on && !blocked);

  const toggle = () => {
    // A selection made before is not painted.
    if (!on) {
      controls.current?.clearSelection();
      dismiss();
    }
    setOn(!on);
  };
  const paint = async (place: NonNullable<BookSelection["place"]>, unchanged: BookSelection["unchanged"]) => {
    // When it is not saved, the selection stays and the error shows.
    const saved = await annotations.highlight(place, lastColor(), null);
    // Meanwhile the user may be selecting something else.
    if (saved && (unchanged?.() ?? true)) controls.current?.clearSelection();
  };
  /** Whether the selection is painted by the mode, so that no menu opens for it. */
  const take = (selection: BookSelection | null): boolean => {
    if (!on || writing || !selection?.markable || !selection.place) return false;
    dismiss();
    const { unchanged } = selection;
    // Also when the save failed: only another gesture tries again.
    if (unchanged && tried.current.has(unchanged)) return true;
    if (unchanged) tried.current.add(unchanged);
    void paint(selection.place, unchanged);
    return true;
  };
  return { on, toggle, stop: () => setOn(false), take };
}

/** The keys 1 to 5 change the color, as in the menu of a selection. */
function useColorKeys(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      const chosen = COLORS[Number(event.key) - 1];
      if (!chosen) return;
      event.preventDefault();
      rememberColor(chosen.color);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
}
