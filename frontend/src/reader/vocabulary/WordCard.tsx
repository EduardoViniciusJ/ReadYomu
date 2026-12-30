import { CheckIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "../../components/ui/popover";
import type { MessageKey, Messages } from "../../i18n";
import type { VocabWord } from "../../vocabulary/contracts";

interface Props {
  word: VocabWord;
  /** Of the underlined word, on the app's screen. */
  rect: DOMRect;
  onLearned(): void;
  onClose(): void;
  /** Why it was not marked as learned. */
  error: MessageKey | null;
  t: Messages;
}

/** What was saved of an underlined word. */
export function WordCard({ word, rect, onLearned, onClose, error, t }: Props) {
  const anchor = useRef({ getBoundingClientRect: () => rect });
  anchor.current = { getBoundingClientRect: () => rect };
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        aria-label={word.word}
        side="bottom"
        sideOffset={8}
        collisionPadding={8}
        className="flex max-w-sm flex-col gap-2 p-3 wrap-anywhere"
        // The keys stay with the book: Space must not mark the word as learned.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={onClose}
        onInteractOutside={onClose}
      >
        <p>
          <strong className="font-semibold">{word.word}</strong>{" "}
          <span className="text-sm">{word.translation || <em className="text-muted-foreground">{t.wordNoTranslation}</em>}</span>
        </p>
        {word.sentence && <p className="text-sm text-muted-foreground">{word.sentence}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t[error]}
          </p>
        )}
        <div className="flex justify-end">
          <Button size="sm" onClick={onLearned}>
            <CheckIcon />
            {t.wordLearn}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
