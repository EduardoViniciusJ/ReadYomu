import type { Messages } from "../../i18n";
import { CloseIcon, PauseIcon, PlayIcon, StopIcon } from "../icons";
import type { ReadingStatus } from "./useReadAloud";

const RATES = [50, 75, 100, 125, 150, 200, 250, 300];

interface ReadAloudBarProps {
  status: ReadingStatus;
  rate: number;
  voices: SpeechSynthesisVoice[];
  voice: string | null;
  /** Shown instead of the controls when there is no voice for the book. */
  missing: string | null;
  notice: string | null;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onRate: (rate: number) => void;
  onVoice: (name: string) => void;
  onClose: () => void;
  t: Messages;
}

/** Its own bar, above the footer. */
export function ReadAloudBar(props: ReadAloudBarProps) {
  const { status, rate, voices, voice, missing, notice, onPlay, onPause, onStop, onRate, onVoice, onClose, t } = props;
  const playing = status === "playing";
  const rates = RATES.includes(rate) ? RATES : [...RATES, rate].sort((a, b) => a - b);
  return (
    <section aria-label={t.readAloud} className="flex shrink-0 flex-wrap items-center gap-2 border-t border-base-300 px-3 py-2">
      {missing ? (
        <p className="text-sm">{missing}</p>
      ) : (
        <>
          <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={playing ? t.pause : t.play} title={playing ? t.pause : t.play} onClick={playing ? onPause : onPlay}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={t.stop} title={t.stop} disabled={status === "idle"} onClick={onStop}>
            <StopIcon />
          </button>
          <select className="select select-sm w-auto" aria-label={t.speed} title={t.speed} value={rate} onChange={(event) => onRate(Number(event.target.value))}>
            {rates.map((percent) => (
              <option key={percent} value={percent}>
                {percent / 100}×
              </option>
            ))}
          </select>
          <select className="select select-sm w-auto max-w-72 min-w-0" aria-label={t.voice} title={t.voice} value={voice ?? ""} onChange={(event) => onVoice(event.target.value)}>
            {voices.map(({ name, lang }) => (
              <option key={name} value={name}>
                {name} ({lang})
              </option>
            ))}
          </select>
        </>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      <button type="button" className="btn btn-square btn-ghost btn-sm ml-auto" aria-label={t.close} title={t.close} onClick={onClose}>
        <CloseIcon />
      </button>
    </section>
  );
}
