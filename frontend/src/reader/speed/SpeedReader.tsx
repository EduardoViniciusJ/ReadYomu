import { ChevronDownIcon, ChevronUpIcon, PauseIcon, PlayIcon, SkipBackIcon, XIcon } from "lucide-react";
import { useUiScale } from "../uiScale";
import { guidedSize } from "./guidedSize";
import { type CSSProperties, type MouseEvent, useEffect, useRef, useState } from "react";
import { IconButton } from "../../components/ui/icon-button";
import type { HighlightColor, ReadingSettings } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { pressed, SPEED_KEYS } from "../../keys";
import type { Annotations } from "../annotations/useAnnotations";
import { guideColor, pageColors } from "../epub/pageColors";
import { PausedSentence, type SentenceKeys } from "./PausedSentence";
import type { SpeedState } from "./session";
import { MAX_WPM, MIN_WPM } from "./timing";
import type { Mark } from "./types";
import { guided } from "./words";

interface SpeedReaderProps {
  state: SpeedState;
  marks: Mark[];
  annotations: Annotations;
  settings: ReadingSettings;
  error: MessageKey | null | undefined;
  onPlay: () => void;
  onPause: () => void;
  onBack: () => void;
  onSpeed: (direction: 1 | -1) => void;
  onClose: () => void;
  t: Messages;
}

/** The mouse leaves the focus where it was, so the space bar goes on playing. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** One word at a time over the reader. Not a native dialog, which would cover the notices of the app. */
export function SpeedReader(props: SpeedReaderProps) {
  const { state, marks, annotations, settings, error, onPlay, onPause, onBack, onSpeed, onClose, t } = props;
  const { status, sentence, words, at } = state;
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<SentenceKeys>(null);
  useEffect(() => root.current?.focus(), []);
  const playing = status === "playing";
  // A note half written is not lost by a key or a button of the reading.
  const [writing, setWriting] = useState(false);
  const stopWriting = () => {
    setWriting(false);
    root.current?.focus();
  };
  const colors = pageColors(settings);
  const word = words[at];

  const latest = useRef<(event: KeyboardEvent) => void>(() => {});
  latest.current = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const onButton = event.target instanceof Element && event.target.closest("button") !== null;
    if (pressed(SPEED_KEYS.exit, event)) {
      (writing ? stopWriting : onClose)();
    } else if (writing) return;
    else if (pressed(SPEED_KEYS.faster, event)) onSpeed(1);
    else if (pressed(SPEED_KEYS.slower, event)) onSpeed(-1);
    else if (pressed(SPEED_KEYS.play, event)) {
      if (onButton) return;
      if (!event.repeat) (playing ? onPause : onPlay)();
    } else if (pressed(SPEED_KEYS.back, event)) {
      if (!event.repeat) onBack();
    } else if (event.repeat || !panel.current?.press(event.key.toLowerCase())) return;
    event.preventDefault();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => latest.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const over = word && marks.find(({ start, end }) => start < word.end && end > word.start);
  const color = annotations.highlights.find(({ id }) => id === over?.id)?.color ?? null;
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={t.speedReading}
      tabIndex={-1}
      data-page-theme={settings.pageTheme}
      className="absolute inset-0 z-30 flex flex-col outline-none"
      style={{ background: colors.background, color: colors.text, fontFamily: settings.font === "sans" ? "Inter, system-ui, sans-serif" : '"Source Serif 4", Georgia, serif' }}
    >
      {error && (
        <p role="alert" className="absolute inset-x-0 top-3 text-center font-sans text-sm">
          {t[error]}
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-rows-[2fr_auto_3fr]">
        <div />
        <GuidedLine text={word?.text ?? ""} guide={guideColor(colors)} highlight={color} />
        <div className="min-h-0 overflow-y-auto px-6 pt-6 pb-4">
          {!playing && sentence && (
            <PausedSentence
              ref={panel}
              sentence={sentence}
              words={words}
              at={at}
              marks={marks}
              annotations={annotations}
              writing={writing}
              onWrite={() => setWriting(true)}
              onDone={stopWriting}
              t={t}
            />
          )}
        </div>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border bg-card px-3 py-2 font-sans text-card-foreground" onMouseDown={keepFocus}>
        <IconButton aria-label={t.speedReadingBack} hint={`${t.speedReadingBack} (${SPEED_KEYS.back.shown})`} disabled={!sentence || writing} onClick={onBack}>
          <SkipBackIcon />
        </IconButton>
        <IconButton aria-label={playing ? t.pause : t.play} disabled={status === "loading" || status === "ended" || writing} onClick={playing ? onPause : onPlay}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
        <IconButton aria-label={t.speedReadingSlower} hint={`${t.speedReadingSlower} (${SPEED_KEYS.slower.shown})`} disabled={settings.speedReadingWpm <= MIN_WPM} onClick={() => onSpeed(-1)}>
          <ChevronDownIcon />
        </IconButton>
        <p className="text-center text-sm">
          {t.speedReadingWpm.replace("{speed}", String(settings.speedReadingWpm))}
          <span className="block text-xs text-muted-foreground">{t.speedReadingPauses}</span>
        </p>
        <IconButton aria-label={t.speedReadingFaster} hint={`${t.speedReadingFaster} (${SPEED_KEYS.faster.shown})`} disabled={settings.speedReadingWpm >= MAX_WPM} onClick={() => onSpeed(1)}>
          <ChevronUpIcon />
        </IconButton>
        <p role="status" className="min-w-28 text-sm text-muted-foreground">
          {status === "ended" && !error ? t.speedReadingEnd : status === "paused" ? t.speedReadingStart : ""}
        </p>
        <IconButton aria-label={t.close} hint={`${t.close} (${SPEED_KEYS.exit.shown})`} onClick={onClose}>
          <XIcon />
        </IconButton>
      </footer>
    </div>
  );
}

/** The guide letter never moves: the two sides of it are always as wide as each other. */
function GuidedLine({ text, guide, highlight }: { text: string; guide: string; highlight: HighlightColor | null }) {
  const { before, letter, after } = guided(text);
  const line: CSSProperties = highlight
    ? { textDecorationLine: "underline", textDecorationColor: `var(--highlight-${highlight})`, textDecorationThickness: "0.1em", textUnderlineOffset: "0.25em", textDecorationSkipInk: "none" }
    : {};
  // A long word gets smaller instead of leaving the window.
  const fontSize = guidedSize(after.length, useUiScale());
  const tick = <span aria-hidden="true" className="mx-auto block h-3 w-px bg-current opacity-40" />;
  return (
    <div className="py-4">
      {tick}
      <p
        data-testid="speed-word"
        data-highlight={highlight ?? undefined}
        className="grid h-24 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center leading-none whitespace-pre"
        style={{ fontSize }}
      >
        <span className="text-right" style={line}>
          {before}
        </span>
        <span style={{ ...line, color: guide }}>{letter}</span>
        <span style={line}>{after}</span>
      </p>
      {tick}
    </div>
  );
}
