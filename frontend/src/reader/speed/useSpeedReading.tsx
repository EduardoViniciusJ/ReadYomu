import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useDialogOpen } from "../../components/ui/dialog";
import type { ReadingSettings } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import type { Annotations } from "../annotations/useAnnotations";
import type { BookViewControls } from "../types";
import { SpeedSession, type SpeedState } from "./session";
import { SpeedReader } from "./SpeedReader";
import { nextSpeed } from "./timing";
import type { Mark } from "./types";

interface Options {
  controls: RefObject<BookViewControls | null>;
  annotations: Annotations;
  settings: ReadingSettings;
  onSettings: (next: ReadingSettings) => void;
  /** The last thing that failed in the reader, which this covers. */
  error: MessageKey | null | undefined;
  t: Messages;
}

/** Everything about speed reading that the reader frame needs: opening it, the screen and when to forget the place. */
export function useSpeedReading({ controls, annotations, settings, onSettings, error, t }: Options) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SpeedState | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const session = useRef<SpeedSession | null>(null);
  const speed = useRef(settings.speedReadingWpm);
  speed.current = settings.speedReadingWpm;

  const forget = useCallback(() => {
    session.current?.close();
    session.current = null;
  }, []);
  const start = () => {
    const source = controls.current?.speed;
    if (!source) return;
    // Coming back without having moved goes on from the same sentence.
    if (!session.current?.isHere() || source.hasSelection()) {
      forget();
      session.current = new SpeedSession(source, () => speed.current, setState);
    }
    setState(session.current?.state ?? null);
    setOpen(true);
  };
  /** The book is already on the page of the word, with the sentence marked. */
  const close = () => {
    session.current?.pause();
    setOpen(false);
    controls.current?.focus();
  };
  /** The user went somewhere else in the book. */
  const moved = useCallback(() => {
    forget();
    setOpen(false);
  }, [forget]);
  useEffect(() => forget, [forget]);

  // Nobody is reading while the window is behind another.
  useEffect(() => {
    if (!open) return;
    const pause = () => session.current?.pause();
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", pause);
    return () => {
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [open]);

  // Nor behind a dialog of the app, such as the memory: the window keeps the focus then.
  const covered = useDialogOpen();
  useEffect(() => {
    if (covered) session.current?.pause();
  }, [covered]);

  // After the view placed the highlights: its effects run before the ones of the frame.
  const sentence = state?.sentence ?? null;
  const { highlights } = annotations;
  useEffect(() => setMarks(open && sentence ? sentence.marks() : []), [open, sentence, highlights]);

  const screen = open && state && (
    <SpeedReader
      state={state}
      marks={marks}
      annotations={annotations}
      settings={settings}
      error={state.problem ?? error}
      onPlay={() => session.current?.play()}
      onPause={() => session.current?.pause()}
      onBack={() => session.current?.back()}
      onSpeed={(direction) => onSettings({ ...settings, speedReadingWpm: nextSpeed(settings.speedReadingWpm, direction) })}
      onClose={close}
      t={t}
    />
  );
  return { open, start, moved, screen };
}
