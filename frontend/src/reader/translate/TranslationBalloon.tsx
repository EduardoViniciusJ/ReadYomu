import { type ReactNode, useMemo, useRef } from "react";
import { Button } from "../../components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "../../components/ui/popover";
import type { Messages } from "../../i18n";
import type { TranslationSettings, WordSenses as Senses } from "../../translation/contracts";
import { useCloseOnBlur } from "../useCloseOnBlur";
import { noticeOf } from "./notice";
import { type PickerStore, TranslatorPicker } from "./TranslatorPicker";
import type { Answer } from "./useAnswer";
import { WordSenses } from "./WordSenses";

interface TranslationBalloonProps {
  answer: Answer;
  /** What each dictionary says of the word. */
  found: Senses[];
  onOpenLink: (url: string) => void;
  /** The text is already in the language to translate to: there is nothing to ask. */
  sameLanguage?: boolean;
  /** Where the text is on the app's screen. */
  rect: DOMRect;
  /** The language of the translation. */
  to: string;
  backend: PickerStore;
  saved: TranslationSettings;
  /** The notice of the online translators is open. */
  asking: boolean;
  onAsking: (asking: boolean) => void;
  /** The mouse came to the balloon, or left it. */
  onStay: () => void;
  onOut: () => void;
  onClose: () => void;
  /** Goes to where the offline package is downloaded. */
  onPackage?: () => void;
  /** The button that keeps the word. */
  save?: ReactNode;
  t: Messages;
}

/** The translation over the page. The keyboard stays in the book. */
export function TranslationBalloon({ answer, found, onOpenLink, sameLanguage = false, rect, to, backend, saved, asking, onAsking, onStay, onOut, onClose, onPackage, save, t }: TranslationBalloonProps) {
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => rect } }), [rect]);
  const content = useRef<HTMLDivElement>(null);
  // A click on the book lands in its frame: the window only loses the focus.
  useCloseOnBlur(!asking, onClose);
  const keepFocus = (event: Event) => event.preventDefault();
  /** Whoever is choosing in the list has the mouse over it, out of the balloon. */
  const leave = () => {
    if (!asking && !content.current?.contains(document.activeElement)) onOut();
  };
  const notice = sameLanguage ? { text: "balloonSameLanguage" as const, action: null } : noticeOf(answer);
  const { text, pending } = answer;
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        ref={content}
        aria-label={t.translation}
        // Above, not to cover what comes next.
        side="top"
        sideOffset={8}
        collisionPadding={12}
        className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
        onOpenAutoFocus={keepFocus}
        onCloseAutoFocus={keepFocus}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (!asking) onClose();
        }}
        onInteractOutside={() => !asking && onClose()}
        onMouseEnter={onStay}
        onMouseLeave={leave}
      >
        <div aria-live="polite" className="min-h-6 space-y-2 overflow-y-auto">
          {text && (
            <p lang={to} className="font-serif text-base leading-relaxed wrap-anywhere">
              {text}
            </p>
          )}
          {pending && <p className="text-muted-foreground">{t.translating}</p>}
          <WordSenses found={found} onOpenLink={onOpenLink} t={t} />
          {notice && <p className="text-xs text-muted-foreground">{t[notice.text]}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!sameLanguage && <TranslatorPicker backend={backend} saved={saved} onAsking={onAsking} t={t} />}
          {notice?.action === "retry" && <Button onClick={answer.retry}>{t.updateRetry}</Button>}
          {notice?.action === "package" && onPackage && <Button onClick={onPackage}>{t.balloonDownload}</Button>}
          {save}
        </div>
      </PopoverContent>
    </Popover>
  );
}
