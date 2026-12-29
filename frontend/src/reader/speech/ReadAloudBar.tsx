import { PauseIcon, PlayIcon, SquareIcon, XIcon } from "lucide-react";
import { IconButton } from "../../components/ui/icon-button";
import { NativeSelect } from "../../components/ui/native-select";
import type { VoiceGender } from "../../contracts";
import type { Messages } from "../../i18n";
import type { ReadingStatus } from "./useReadAloud";
import { voiceLabel } from "./voices";

export const RATES = [50, 75, 100, 125, 150, 200, 250, 300];

interface ReadAloudBarProps {
  status: ReadingStatus;
  rate: number;
  voices: SpeechSynthesisVoice[];
  voice: string | null;
  genders: Record<string, VoiceGender>;
  /** To correct the book's language; `spoken` is the one in use, null when unknown. */
  languages: { tag: string; name: string }[];
  spoken: string | null;
  /** Shown instead of the controls when there is no voice for the book. */
  missing: string | null;
  notice: string | null;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onRate: (rate: number) => void;
  onVoice: (name: string) => void;
  /** `null`: back to the language of the text. */
  onLanguage: (tag: string | null) => void;
  onClose: () => void;
  t: Messages;
}

/** Its own bar, above the footer. */
export function ReadAloudBar(props: ReadAloudBarProps) {
  const { status, rate, voices, voice, genders, languages, spoken, missing, notice, t } = props;
  const { onPlay, onPause, onStop, onRate, onVoice, onLanguage, onClose } = props;
  const playing = status === "playing";
  const rates = RATES.includes(rate) ? RATES : [...RATES, rate].sort((a, b) => a - b);
  return (
    <section data-voice-bar aria-label={t.readAloud} className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-3 py-2">
      {missing ? (
        <p className="text-sm">{missing}</p>
      ) : (
        <>
          <IconButton aria-label={playing ? t.pause : t.play} onClick={playing ? onPause : onPlay}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </IconButton>
          <IconButton aria-label={t.stop} disabled={status === "idle"} onClick={onStop}>
            <SquareIcon />
          </IconButton>
          <NativeSelect aria-label={t.speed} title={t.speed} value={rate} onChange={(event) => onRate(Number(event.target.value))}>
            {rates.map((percent) => (
              <option key={percent} value={percent}>
                {percent / 100}×
              </option>
            ))}
          </NativeSelect>
          <NativeSelect className="max-w-72 min-w-0" aria-label={t.voice} title={t.voice} value={voice ?? ""} onChange={(event) => onVoice(event.target.value)}>
            {voices.map((option) => (
              <option key={option.name} value={option.name}>
                {voiceLabel(option, genders[option.name], t)}
              </option>
            ))}
          </NativeSelect>
        </>
      )}
      {languages.length > 0 && (
        <NativeSelect className="max-w-48 min-w-0" aria-label={t.bookLanguage} title={t.bookLanguage} value={spoken ?? ""} onChange={(event) => onLanguage(event.target.value === "auto" ? null : event.target.value)}>
          {!spoken && <option value="">{t.anyLanguage}</option>}
          <option value="auto">{t.automaticLanguage}</option>
          {languages.map(({ tag, name }) => (
            <option key={tag} value={tag}>
              {name}
            </option>
          ))}
        </NativeSelect>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      <IconButton className="ml-auto" aria-label={t.close} onClick={onClose}>
        <XIcon />
      </IconButton>
    </section>
  );
}
