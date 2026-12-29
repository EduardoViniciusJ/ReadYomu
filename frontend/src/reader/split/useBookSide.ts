import { type RefObject, useCallback, useMemo, useRef, useState } from "react";
import type { Backend } from "../../contracts";
import type { MessageKey } from "../../i18n";
import { pausingOnMove } from "../speech/pausingOnMove";
import type { BookLocation, BookViewControls, TocItem } from "../types";
import { usePlaceHistory } from "../usePlaceHistory";

/** `first` is the reading; `second` is only for looking things up. */
export type SideId = "first" | "second";

interface Options {
  id: SideId;
  backend: Backend;
  /** The user went to another place in this side. */
  onMoved: (id: SideId) => void;
  /** The view of this side can be moved. */
  onOpened: (id: SideId) => void;
  onFailed: () => void;
}

/** What each side of the book has of its own: its view, its place and its history. */
export interface BookSide {
  id: SideId;
  backend: Backend;
  controls: RefObject<BookViewControls | null>;
  toc: TocItem[] | null;
  location: BookLocation | null;
  history: ReturnType<typeof usePlaceHistory>;
  toolbar: HTMLElement | null;
  setToolbar: (element: HTMLElement | null) => void;
  onReady: (toc: TocItem[], controls: BookViewControls) => void;
  onToc: (toc: TocItem[]) => void;
  onLocation: (location: BookLocation) => void;
  /** What failed in this view. */
  error: MessageKey | null;
  onError: (error: MessageKey) => void;
  /** The user is marking an area of a page of this side. */
  picking: boolean;
  onPicking: (picking: boolean) => void;
  /** The view closed. */
  forget: () => void;
}

export function useBookSide({ id, backend, onMoved, onOpened, onFailed }: Options): BookSide {
  const controls = useRef<BookViewControls | null>(null);
  const [toc, setToc] = useState<TocItem[] | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [picking, setPicking] = useState(false);
  const latest = useRef({ onMoved, onOpened, onFailed });
  latest.current = { onMoved, onOpened, onFailed };

  const history = usePlaceHistory();
  const { remember, arrived } = history;
  const onLocation = useCallback(
    (next: BookLocation) => {
      setLocation(next);
      arrived();
    },
    [arrived],
  );
  const onReady = useCallback(
    (items: TocItem[], next: BookViewControls) => {
      controls.current = remember(pausingOnMove(next, () => latest.current.onMoved(id)));
      latest.current.onOpened(id);
      setToc(items);
    },
    [remember, id],
  );
  const onError = useCallback((key: MessageKey) => {
    setError(key);
    latest.current.onFailed();
  }, []);
  const forget = useCallback(() => {
    controls.current = null;
    setToc(null);
    setLocation(null);
    setError(null);
    setPicking(false);
  }, []);
  return useMemo(
    () => ({ id, backend, controls, toc, location, history, toolbar, setToolbar, onReady, onToc: setToc, onLocation, error, onError, picking, onPicking: setPicking, forget }),
    [id, backend, toc, location, history, toolbar, onReady, onLocation, error, onError, picking, forget],
  );
}
