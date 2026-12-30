import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Messages } from "../../i18n";
import type { TranslationSettings, TranslationStore } from "../../translation/contracts";
import { sentencesIn } from "../speech/sentences";
import { primaryLanguage } from "../speech/voices";
import { markRange } from "../textMatch";
import type { BookSelection } from "../types";
import type { PointedText } from "./textAt";
import { TranslationBalloon } from "./TranslationBalloon";
import { useAnswer } from "./useAnswer";
import type { TextWatcher } from "./watchText";
import { wordAt } from "./wordAt";

/** Time to go from the text to the balloon. */
export const LEAVE_MS = 250;
export const TRANSLATED_MARK = "translated";

export type BalloonStore = Pick<TranslationStore, "translate" | "listTranslators" | "setTranslator" | "setTranslationHover">;

interface Options {
  backend: BalloonStore;
  saved: TranslationSettings;
  /** Of the book; null when nobody knows. */
  from: string | null;
  to: string;
  /** Something else is over the book, or has the mouse. */
  blocked: boolean;
  onError: (reason: unknown) => void;
  onPackage?: () => void;
  t: Messages;
}

interface Target {
  sentences: string[];
  word: string | null;
  rect: DOMRect;
  /** In the page; null for a selection, which is already marked. */
  range: Range | null;
}

/** Which text the balloon translates, and until when it stays. */
export function useTranslationBalloon({ backend, saved, from, to, blocked, onError, onPackage, t }: Options) {
  const [target, setTarget] = useState<Target | null>(null);
  /** The notice of the online translators is over the page, and the balloon waits under it. */
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sameLanguage = from !== null && primaryLanguage(from) === primaryLanguage(to);
  const answer = useAnswer(backend, useMemo(() => (target && !sameLanguage ? { ...target, from, to } : null), [target, sameLanguage, from, to]), saved.translator);

  const close = useCallback(() => {
    clearTimeout(timer.current);
    setTarget(null);
    setAsking(false);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stay = useCallback(() => clearTimeout(timer.current), []);
  const range = target?.range ?? null;
  useMark(range);
  const isPinned = target !== null && range === null;
  const out = useCallback(() => {
    clearTimeout(timer.current);
    // What the user asked for with a button stays until it is closed.
    if (!isPinned && !asking) timer.current = setTimeout(close, LEAVE_MS);
  }, [isPinned, asking, close]);
  const onAsking = useCallback((asking: boolean) => {
    clearTimeout(timer.current);
    setAsking(asking);
  }, []);

  const isOn = saved.hover && !blocked && !sameLanguage && !isPinned && !asking;
  useEffect(() => {
    if (blocked) close();
  }, [blocked, close]);

  const latest = useRef({ isOn, out });
  latest.current = { isOn, out };
  const watcher = useMemo(
    (): TextWatcher => ({
      isOn: () => latest.current.isOn,
      rest: (text) => {
        stay();
        setTarget((current) => (current && isSame(current, text) ? current : { ...text }));
      },
      out: () => latest.current.out(),
      stay,
      close,
    }),
    [stay, close],
  );

  const toggle = () => {
    close();
    backend.setTranslationHover(!saved.hover).catch(onError);
  };
  const translate = ({ text, lines = text, rect }: BookSelection) => {
    stay();
    const sentences = sentencesIn(lines, from);
    const [only = ""] = sentences;
    const word = sentences.length === 1 ? wordAt(only, 0, from) : null;
    setTarget({ sentences, word: word?.[1] === only.length ? only : null, rect, range: null });
  };

  const balloon: ReactNode = target && !blocked && (
    <TranslationBalloon answer={answer} sameLanguage={sameLanguage} rect={target.rect} to={to} backend={backend} saved={saved} asking={asking} onAsking={onAsking} onStay={stay} onOut={out} onClose={close} onPackage={onPackage} t={t} />
  );
  return { balloon, watcher, translate, toggle, close };
}

const isSame = ({ sentences, word, range }: Target, next: PointedText) =>
  range !== null && word === next.word && sentences.join() === next.sentences.join() && range.startContainer === next.range.startContainer && range.startOffset === next.range.startOffset;

/** Underlines what is translated, in the page of the book. */
function useMark(range: Range | null) {
  useEffect(() => {
    if (!range) return;
    markRange(range, TRANSLATED_MARK);
    const view = range.startContainer.ownerDocument?.defaultView;
    return () => void view?.CSS?.highlights?.delete(TRANSLATED_MARK);
  }, [range]);
}
