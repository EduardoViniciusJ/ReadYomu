import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconButton } from "../components/ui/icon-button";
import type { Messages } from "../i18n";
import { READER_KEYS } from "../keys";
import { type HistoryPlace, PlaceHistory } from "./history";
import type { BookViewControls } from "./types";

/** By then a jump arrived, or led to the place where the reader already was, which tells nothing. */
const ARRIVES_IN_MS = 1000;
/** The buttons on the side of a mouse. */
const [MOUSE_BACK, MOUSE_FORWARD] = [3, 4];

/** Back and forward in the open book. Closing it forgets the places. */
export function usePlaceHistory() {
  const history = useRef(new PlaceHistory()).current;
  const controls = useRef<BookViewControls | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [can, setCan] = useState({ back: false, forward: false });
  const here = useCallback((): HistoryPlace | null => {
    const place = controls.current?.place();
    if (!place) return null;
    const { segment, offset, cfi, x } = place;
    // Without `x`, going back would stop at the first half of a split page.
    return { segment, offset, cfi, ...(x !== undefined && { x }) };
  }, []);

  const update = useCallback(() => {
    const now = here();
    const next = { back: history.canGoBack(now), forward: history.canGoForward(now) };
    setCan((last) => (last.back === next.back && last.forward === next.forward ? last : next));
  }, [history, here]);

  const arrived = useCallback(() => {
    clearTimeout(timer.current);
    history.arrived();
    update();
  }, [history, update]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const leftFrom = useCallback(
    (place: HistoryPlace | null) => {
      history.leave(place);
      clearTimeout(timer.current);
      timer.current = setTimeout(arrived, ARRIVES_IN_MS);
      update();
    },
    [history, arrived, update],
  );
  /** A link inside the page is about to be followed: only the view knows. */
  const leaving = useCallback(() => leftFrom(here()), [leftFrom, here]);

  /** The same controls, keeping where the reader was before each jump. Not of `showHighlight`: going
   *  through the highlights one by one is reading, and the marks of the bar call `leaving`. */
  const remember = useCallback(
    (next: BookViewControls): BookViewControls => {
      controls.current = next;
      const jump =
        <A extends unknown[]>(go: (...args: A) => void) =>
        (...args: A) => {
          leaving();
          go(...args);
        };
      const { goToProgress } = next;
      return {
        ...next,
        goTo: jump(next.goTo),
        goToPlace: jump(next.goToPlace),
        goToProgress: goToProgress && jump(goToProgress),
        show: jump(next.show),
        goToPage: (typed) => {
          const from = here();
          const found = next.goToPage(typed);
          if (found) leftFrom(from);
          return found;
        },
      };
    },
    [leaving, leftFrom, here],
  );

  const go = useCallback(
    (direction: "back" | "forward") => {
      const place = history[direction](here());
      if (place) controls.current?.goToPlace(place);
      controls.current?.focus();
      update();
    },
    [history, here, update],
  );
  return {
    remember,
    leaving,
    arrived,
    back: useCallback(() => go("back"), [go]),
    forward: useCallback(() => go("forward"), [go]),
    canGoBack: can.back,
    canGoForward: can.forward,
  };
}

/** Calls the action of a side button of the mouse, and keeps the WebView from leaving the app's page. */
export function useMouseHistory(back: () => void, forward: () => void) {
  const latest = useRef({ back, forward });
  latest.current = { back, forward };
  useEffect(() => {
    const onButton = (event: MouseEvent) => {
      if (event.button !== MOUSE_BACK && event.button !== MOUSE_FORWARD) return;
      event.preventDefault();
      if (event.type !== "mouseup") return;
      if (event.button === MOUSE_BACK) latest.current.back();
      else latest.current.forward();
    };
    window.addEventListener("mousedown", onButton);
    window.addEventListener("mouseup", onButton);
    return () => {
      window.removeEventListener("mousedown", onButton);
      window.removeEventListener("mouseup", onButton);
    };
  }, []);
}

interface HistoryButtonsProps {
  history: Pick<ReturnType<typeof usePlaceHistory>, "canGoBack" | "canGoForward">;
  onBack: () => void;
  onForward: () => void;
  t: Messages;
}

export function HistoryButtons({ history, onBack, onForward, t }: HistoryButtonsProps) {
  return (
    <>
      <IconButton hint={`${t.placeBack} (${READER_KEYS.back.shown})`} aria-label={t.placeBack} aria-keyshortcuts="Alt+ArrowLeft" className="size-9.5" disabled={!history.canGoBack} onClick={onBack}>
        <ArrowLeftIcon className="size-4.5" />
      </IconButton>
      <IconButton hint={`${t.placeForward} (${READER_KEYS.forward.shown})`} aria-label={t.placeForward} aria-keyshortcuts="Alt+ArrowRight" className="size-9.5" disabled={!history.canGoForward} onClick={onForward}>
        <ArrowRightIcon className="size-4.5" />
      </IconButton>
    </>
  );
}
