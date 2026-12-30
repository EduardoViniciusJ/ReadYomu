import { Volume2Icon } from "lucide-react";
import { IconButton } from "../../components/ui/icon-button";
import type { Messages } from "../../i18n";

/** How to say a text once, in a voice of its language. */
export interface Speaker {
  canSay(language: string | null): boolean;
  say(text: string, language: string | null): void;
  /** Quiets what was asked with `say`. */
  stop(): void;
  /** How to get a voice for the language. */
  missing(language: string | null): string;
}

/** Without a voice of the language it stays, off, and says why. */
export function SpeakButton({ speaker, text, language, t }: { speaker: Speaker; text: string; language: string | null; t: Messages }) {
  const can = speaker.canSay(language);
  return (
    <span title={can ? undefined : language ? speaker.missing(language) : t.speakNeedsLanguage}>
      <IconButton aria-label={t.speak} disabled={!can} onClick={() => speaker.say(text, language)}>
        <Volume2Icon />
      </IconButton>
    </span>
  );
}
