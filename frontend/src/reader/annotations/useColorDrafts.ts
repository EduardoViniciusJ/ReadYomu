import { useCallback, useEffect, useRef, useState } from "react";
import type { ColorNames, HighlightColor } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";

/** A name being typed, or one Rust did not save and why. */
export interface ColorDraft {
  text: string;
  error: MessageKey | null;
}

export type ColorDrafts = Partial<Record<HighlightColor, ColorDraft>>;

const SAVE_DELAY_MS = 500;

/** The last name sent of a color, until its answer comes. */
interface Sending {
  text: string;
  /** The user is still in the field: what they typed stays as it is, spaces too. */
  typing: boolean;
  done: Promise<void>;
}

/**
 * The names being typed. They live above the forms, so closing one loses neither the text
 * nor the reason of a refusal.
 */
export function useColorDrafts(names: ColorNames, rename: (color: HighlightColor, name: string) => Promise<void>) {
  const [drafts, setDrafts] = useState<ColorDrafts>({});
  // What was typed last, also before the next render.
  const latest = useRef(drafts);
  const saved = useRef(names);
  useEffect(() => {
    saved.current = names;
  }, [names]);
  const sending = useRef<Partial<Record<HighlightColor, Sending>>>({});

  const put = useCallback((color: HighlightColor, draft: ColorDraft | undefined) => {
    latest.current = { ...latest.current, [color]: draft };
    setDrafts(latest.current);
  }, []);
  const timers = useRef<Partial<Record<HighlightColor, number>>>({});

  /** Sends what was typed, after what this color still waits for: two at once could end in any order. */
  const save = useCallback(
    (color: HighlightColor, typing = false): Promise<void> => {
      window.clearTimeout(timers.current[color]);
      const text = latest.current[color]?.text;
      const before = sending.current[color];
      if (before && !typing) before.typing = false;
      if (text === undefined || text === before?.text) return before?.done ?? Promise.resolve();
      if (!before && text === (saved.current[color] ?? "")) {
        if (!typing) put(color, undefined);
        return Promise.resolve();
      }
      const settle = (error: MessageKey | null) => {
        if (sending.current[color] === mine) delete sending.current[color];
        // Something else typed meanwhile stays.
        if (latest.current[color]?.text !== text || (mine.typing && !error)) return;
        put(color, error ? { text, error } : undefined);
      };
      const kept = () => {
        // The names only come with the next render, and going back to the old one must count now.
        saved.current = { ...saved.current, [color]: text };
        settle(null);
      };
      const send = () => rename(color, text).then(kept, (reason: unknown) => settle(errorKey(reason)));
      const mine: Sending = { text, typing, done: before ? before.done.then(send) : send() };
      sending.current[color] = mine;
      return mine.done;
    },
    [put, rename],
  );

  // A page that is closing cannot save any more, so it does not wait for the user to leave.
  const type = useCallback(
    (color: HighlightColor, text: string) => {
      put(color, { text, error: null });
      window.clearTimeout(timers.current[color]);
      timers.current[color] = window.setTimeout(() => void save(color, true), SAVE_DELAY_MS);
    },
    [put, save],
  );

  /** Saves what is still being typed, but not again what was refused. Answers with what is left. */
  const saveAll = useCallback(async (): Promise<ColorDrafts> => {
    const colors = Object.keys(latest.current) as HighlightColor[];
    await Promise.all(colors.filter((color) => !latest.current[color]?.error).map((color) => save(color)));
    return latest.current;
  }, [save]);

  useEffect(() => {
    // A minimized app may be ended without coming back.
    const onHidden = () => document.visibilityState === "hidden" && void saveAll();
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [saveAll]);

  return { drafts, type, save, saveAll };
}
