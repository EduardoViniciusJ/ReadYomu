import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Messages } from "../../i18n";
import type { TranslationSettings, TranslationStore, TranslatorId } from "../../translation/contracts";
import { markRange } from "../textMatch";
import type { BookSelection } from "../types";
import type { NotePlace } from "../../contracts";
import { pointOf } from "../vocabulary/savable";
import type { SaveWord as Save } from "../vocabulary/useSaveWord";
import { SaveWord } from "./SaveWord";
import type { PlacedText } from "./textAt";
import { LanguagePair, type Languages } from "./LanguagePair";
import { isTooLong } from "./limits";
import { SpeakButton, type Speaker } from "./SpeakButton";
import { TranslationBalloon } from "./TranslationBalloon";
import { type Answer, useAnswer } from "./useAnswer";
import { isSameLanguage, selectedText, translatesItself } from "./selected";
import type { TextWatcher } from "./watchText";
import { useWordAnswer, type WordStore } from "./useWordAnswer";

/** Time to go from the text to the balloon. */
export const LEAVE_MS = 250;
/** A selection made with the keys, or with more clicks, is still growing before this. */
export const SETTLED_MS = 250;
export const TRANSLATED_MARK = "translated";

export type BalloonStore = WordStore & Pick<TranslationStore, "listTranslators" | "setTranslator" | "setTranslationHover">;

interface Options {
  backend: BalloonStore;
  saved: TranslationSettings;
  /** Of the book; null when nobody knows. */
  from: string | null;
  to: string;
  /** Something else is over the book, or has the mouse. */
  blocked: boolean;
  /** What is selected, with its menu open. */
  selected: BookSelection | null;
  menu: RefObject<HTMLElement | null>;
  /** Gets the balloon, for its menu to know it. */
  box?: RefObject<HTMLDivElement | null>;
  /** The balloon of the selection was closed, and the selection is still there. */
  onDismissed?: (selection: BookSelection) => void;
  onError: (reason: unknown) => void;
  onPackage?: () => void;
  /** Opens the page of a dictionary in the browser. */
  onOpenLink: (url: string) => void;
  /** Keeps the word of the balloon to study. */
  saveWord?: Save;
  /** Shows the pair of languages, and changes it. */
  languages?: Languages;
  /** Says the word, or the text, of the balloon. */
  speaker?: Speaker;
  t: Messages;
}

interface Target {
  /** What opened it: the balloon of a selection goes away with it, and the one of a button is closed by the user. */
  by: "mouse" | "selection" | "button";
  sentences: string[];
  word: string | null;
  rect: DOMRect;
  /** Only of a selection. */
  end?: DOMRect;
  /** All of it in the page, and its word; null for a selection, which is already marked. */
  range: Range | null;
  spot: Range | null;
  place: () => NotePlace | null;
}

/** Which text the balloon translates, and until when it stays. */
export function useTranslationBalloon({ backend, saved, from, to, blocked, selected, menu, box, onDismissed, onError, onPackage, onOpenLink, saveWord, languages, speaker, t }: Options) {
  const [target, setTarget] = useState<Target | null>(null);
  /** The notice of the online translators is over the page, and the balloon waits under it. */
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sameLanguage = isSameLanguage(from, to);
  const shown = useShown({ backend, target, from, to, sameLanguage, translator: saved.translator });

  const by = target?.by;
  const latest = useRef({ by, selected, onDismissed, speaker, isWhole: shown.isWhole, isOn: false, out: () => {} });
  latest.current = { ...latest.current, by, selected, onDismissed, speaker, isWhole: shown.isWhole };
  const close = useCallback(() => {
    clearTimeout(timer.current);
    const { by, selected, onDismissed, speaker } = latest.current;
    // A passage takes long to say; the word of a balloon that only followed the mouse may end.
    if (by && by !== "mouse") speaker?.stop();
    if (by === "selection" && selected) onDismissed?.(selected);
    setTarget(null);
    setAsking(false);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stay = useCallback(() => clearTimeout(timer.current), []);
  useMark((shown.isWhole ? target?.range : shown.isReady && target?.spot) || null);
  const isPinned = target !== null && by !== "mouse";
  const out = useCallback(() => {
    clearTimeout(timer.current);
    // What the user asked for with a button stays until it is closed.
    if (!isPinned && !asking) timer.current = setTimeout(close, LEAVE_MS);
  }, [isPinned, asking, close]);
  const onAsking = useCallback((asking: boolean) => {
    clearTimeout(timer.current);
    setAsking(asking);
  }, []);

  const isOn = saved.hover && !blocked && !sameLanguage && !isPinned && !asking && !selected;
  useEffect(() => {
    if (blocked) close();
  }, [blocked, close]);

  latest.current = { ...latest.current, isOn, out };
  const watcher = useMemo(
    (): TextWatcher => ({
      isOn: () => latest.current.isOn,
      isWhole: () => latest.current.isWhole,
      rest: (text) => {
        stay();
        setTarget((current) => (current && isSame(current, text) ? current : { ...text, by: "mouse" }));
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
  const open = useCallback(
    (selection: BookSelection, by: Target["by"]) => {
      const { rect: end, area = end, place } = selection;
      stay();
      setTarget({ ...selectedText(selection, from), by, rect: area, end, range: null, spot: null, place: () => place && pointOf(place) });
    },
    [from, stay],
  );
  const translate = (selection: BookSelection) => open(selection, "button");
  const { hover } = saved;
  const itself = useMemo(() => (selected && translatesItself(selected, { hover, from, to }) ? selected : null), [selected, hover, from, to]);
  useEffect(() => {
    if (itself) {
      const settled = setTimeout(() => open(itself, "selection"), SETTLED_MS);
      return () => clearTimeout(settled);
    }
    if (latest.current.by === "selection") close();
  }, [itself, open, close]);

  const { answer, found, isWhole, isReady } = shown;
  const save = target?.word && saveWord && !sameLanguage && !answer.pending && (
    <SaveWord key={JSON.stringify([target.word, target.sentences])} word={target.word} sentence={target.sentences[0] ?? ""} found={found} alone={isWhole ? null : answer.text || null} place={target.place} saveWord={saveWord} t={t} />
  );
  const text = target && (target.word ?? target.sentences.join(" "));
  const tools = target && (languages || speaker) && (
    <>
      {languages && <LanguagePair backend={backend} translator={saved.translator} from={from} to={to} t={t} {...languages} />}
      {speaker && text && !isTooLong(target.sentences) && <SpeakButton speaker={speaker} text={text} language={from} t={t} />}
    </>
  );
  const balloon: ReactNode = target && isReady && !blocked && (
    <TranslationBalloon box={box} isSmall={!isWhole} menu={by === "selection" ? menu : undefined} answer={answer} found={found} onOpenLink={onOpenLink} sameLanguage={sameLanguage} rect={target.rect} end={target.end} to={to} backend={backend} saved={saved} asking={asking} onAsking={onAsking} onStay={stay} onOut={out} onClose={close} onPackage={onPackage} save={save || null} tools={tools} pronunciation={shown.pronunciation} t={t} />
  );
  return { balloon, watcher, translate, toggle, close };
}

interface Asked extends Pick<Options, "backend" | "from" | "to"> {
  target: Target | null;
  sameLanguage: boolean;
  translator: TranslatorId;
}

/** What the balloon shows: only the word or, when nobody knows it, the whole text around it. */
function useShown({ backend, target, from, to, sameLanguage, translator }: Asked) {
  const word = sameLanguage ? null : (target?.word ?? null);
  const known = useWordAnswer(backend, word ? { word, from, to } : null, translator);
  const text = target && JSON.stringify([translator, target.sentences]);
  /** The text shown whole last: it stays while another word of it is looked for. */
  const [last, setLast] = useState<string | null>(null);
  const isSettled = !word || known.state === "known" || known.state === "unknown";
  const isWhole = !word || known.state === "unknown" || (!isSettled && last === text);
  useEffect(() => {
    if (isSettled) setLast(isWhole ? text : null);
  }, [isSettled, isWhole, text]);
  const whole = useAnswer(backend, useMemo(() => (target && isWhole && !sameLanguage ? { sentences: target.sentences, from, to } : null), [target, isWhole, sameLanguage, from, to]), translator);
  if (isWhole) return { answer: whole, found: [], isWhole, isReady: true, pronunciation: undefined };
  const answer: Answer = { ...whole, text: known.alone ?? "", pending: known.state === "waiting", translator: known.translator, skipped: known.skipped };
  return { answer, found: known.found, isWhole, isReady: known.state !== "looking", pronunciation: known.pronunciation };
}

const isSame = ({ sentences, word, range, spot }: Target, next: PlacedText) =>
  word === next.word && sentences.join() === next.sentences.join() && startsWith(range, next.range) && (!word || startsWith(spot, next.spot));

const startsWith = (one: Range | null, other: Range) => one?.startContainer === other.startContainer && one.startOffset === other.startOffset;

/** Underlines what is translated, in the page of the book. */
function useMark(range: Range | null) {
  useEffect(() => {
    if (!range) return;
    markRange(range, TRANSLATED_MARK);
    const view = range.startContainer.ownerDocument?.defaultView;
    return () => void view?.CSS?.highlights?.delete(TRANSLATED_MARK);
  }, [range]);
}
