import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Messages } from "../../i18n";
import type { DictionaryStore, TranslationSettings, TranslationStore } from "../../translation/contracts";
import { sentencesIn } from "../speech/sentences";
import { primaryLanguage } from "../speech/voices";
import { markRange } from "../textMatch";
import type { BookSelection } from "../types";
import type { NotePlace } from "../../contracts";
import { pointOf } from "../vocabulary/savable";
import type { SaveWord as Save } from "../vocabulary/useSaveWord";
import { SaveWord } from "./SaveWord";
import type { PlacedText } from "./textAt";
import { TranslationBalloon } from "./TranslationBalloon";
import { useAnswer } from "./useAnswer";
import type { TextWatcher } from "./watchText";
import { useWordSenses } from "./useWordSenses";
import { wordAt } from "./wordAt";

/** Time to go from the text to the balloon. */
export const LEAVE_MS = 250;
export const TRANSLATED_MARK = "translated";

export type BalloonStore = Pick<TranslationStore, "translate" | "listTranslators" | "setTranslator" | "setTranslationHover"> & Pick<DictionaryStore, "lookUpWord">;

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
  /** Opens the page of a dictionary in the browser. */
  onOpenLink: (url: string) => void;
  /** Keeps the word of the balloon to study. */
  saveWord?: Save;
  t: Messages;
}

interface Target {
  sentences: string[];
  word: string | null;
  rect: DOMRect;
  /** In the page; null for a selection, which is already marked. */
  range: Range | null;
  place: () => NotePlace | null;
}

/** Which text the balloon translates, and until when it stays. */
export function useTranslationBalloon({ backend, saved, from, to, blocked, onError, onPackage, onOpenLink, saveWord, t }: Options) {
  const [target, setTarget] = useState<Target | null>(null);
  /** The notice of the online translators is over the page, and the balloon waits under it. */
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sameLanguage = from !== null && primaryLanguage(from) === primaryLanguage(to);
  const answer = useAnswer(backend, useMemo(() => (target && !sameLanguage ? { ...target, from, to } : null), [target, sameLanguage, from, to]), saved.translator);

  // Also when nobody could translate: the dictionaries need no internet.
  const isWord = target?.word && from && !sameLanguage && !answer.pending;
  const listed = useWordSenses(backend, isWord ? { word: target.word ?? "", from, to, translation: answer.text || null } : null);
  const found = [listed ?? [], answer.senses ?? []].flat();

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
  const translate = ({ text, lines = text, rect, place }: BookSelection) => {
    stay();
    const sentences = sentencesIn(lines, from);
    const [only = ""] = sentences;
    const word = sentences.length === 1 ? wordAt(only, 0, from) : null;
    setTarget({ sentences, word: word?.[1] === only.length ? only : null, rect, range: null, place: () => place && pointOf(place) });
  };

  const save = target?.word && saveWord && !sameLanguage && !answer.pending && (
    <SaveWord key={JSON.stringify([target.word, target.sentences])} word={target.word} sentence={target.sentences[0] ?? ""} found={found} place={target.place} saveWord={saveWord} t={t} />
  );
  const balloon: ReactNode = target && !blocked && (
    <TranslationBalloon answer={answer} found={found} onOpenLink={onOpenLink} sameLanguage={sameLanguage} rect={target.rect} to={to} backend={backend} saved={saved} asking={asking} onAsking={onAsking} onStay={stay} onOut={out} onClose={close} onPackage={onPackage} save={save || null} t={t} />
  );
  return { balloon, watcher, translate, toggle, close };
}

const isSame = ({ sentences, word, range }: Target, next: PlacedText) =>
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
