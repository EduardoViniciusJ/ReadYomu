import { type MouseEvent, type ReactNode, type RefObject, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "../../components/ui/popover";
import type { Messages } from "../../i18n";
import { cn } from "../../lib/utils";
import type { TranslationSettings, WordSenses as Senses } from "../../translation/contracts";
import { useCloseOnBlur } from "../useCloseOnBlur";
import { clearOf } from "./anchor";
import { noticeOf } from "./notice";
import { type PickerStore, TranslatorPicker } from "./TranslatorPicker";
import type { Answer } from "./useAnswer";
import { WordSenses } from "./WordSenses";

/** The height of the controls (`min-h-18`, two lines) and of the space before them: kept free, so that they never push the balloon to the other side of the text. */
const CONTROLS = 80;
const EDGE = 12;

interface TranslationBalloonProps {
  /** The balloon itself, for whatever is open with it. */
  box?: RefObject<HTMLDivElement | null>;
  /** Only about a word. */
  isSmall?: boolean;
  /** The menu of the selected text, open with the balloon. */
  menu?: RefObject<HTMLElement | null>;
  answer: Answer;
  /** What each dictionary says of the word. */
  found: Senses[];
  onOpenLink: (url: string) => void;
  /** The text is already in the language to translate to: there is nothing to ask. */
  sameLanguage?: boolean;
  /** Where the text is on the app's screen. */
  rect: DOMRect;
  /** Where its end is, when it may take the whole screen. */
  end?: DOMRect;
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
  /** The languages and the button to listen. */
  tools?: ReactNode;
  /** How the word is read, in latin letters. */
  pronunciation?: string;
  t: Messages;
}

/** The translation over the page. The keyboard stays in the book. */
export function TranslationBalloon({ box, isSmall = false, menu, answer, found, onOpenLink, sameLanguage = false, rect, end, to, backend, saved, asking, onAsking, onStay, onOut, onClose, onPackage, save, tools, pronunciation, t }: TranslationBalloonProps) {
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => (end ? clearOf(rect, boxOf(menu), window.innerHeight, end) : rect) } }), [rect, end, menu]);
  const [isInside, setInside] = useState(false);
  // A click on the book lands in its frame: the window only loses the focus.
  // A selection has its own end.
  useCloseOnBlur(!asking && !menu, onClose);
  const keepFocus = (event: Event) => event.preventDefault();
  const come = () => {
    // Also when it is already inside: a list may have kept it, with the close still to come.
    onStay();
    setInside(true);
  };
  /** Whoever is choosing in the list has the mouse over it, out of the balloon. */
  const leave = ({ currentTarget }: MouseEvent) => {
    if (!isInside || asking || currentTarget.contains(document.activeElement)) return;
    setInside(false);
    onOut();
  };
  const notice = sameLanguage ? { text: "balloonSameLanguage" as const, action: null } : noticeOf(answer);
  const { text, pending } = answer;
  const hasControls = !sameLanguage || Boolean(save) || Boolean(tools);
  const edge = isInside || !hasControls ? EDGE : EDGE + CONTROLS;
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        ref={box}
        aria-label={t.translation}
        // Above, not to cover what comes next.
        side="top"
        sideOffset={8}
        collisionPadding={{ top: edge, bottom: edge, left: EDGE, right: EDGE }}
        // The menu finds its place later, and may change its size.
        updatePositionStrategy={menu ? "always" : "optimized"}
        // The controls come on the far side: what is under the mouse stays there.
        className={cn("flex max-h-[min(24rem,var(--radix-popover-content-available-height))] max-w-[calc(100vw-2rem)] flex-col gap-2 data-[side=top]:flex-col-reverse", isSmall ? "w-80" : "w-96")}
        onOpenAutoFocus={keepFocus}
        onCloseAutoFocus={keepFocus}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (!asking) onClose();
        }}
        onInteractOutside={({ target }) => !asking && !menu?.current?.contains(target as Node) && onClose()}
        onMouseDown={keepSelection}
        onFocus={() => setInside(true)}
        // Not when it enters: the balloon may grow over a still mouse before it finds its place.
        onMouseMove={come}
        onMouseLeave={leave}
      >
        <div aria-live="polite" className="min-h-6 space-y-2 overflow-y-auto">
          {text && (
            <p lang={to} className="font-serif text-base leading-relaxed wrap-anywhere">
              {text}
            </p>
          )}
          {pronunciation && <p className="text-sm text-muted-foreground">{pronunciation}</p>}
          {pending && <p className="text-muted-foreground">{t.translating}</p>}
          <WordSenses key={found[0]?.word} found={found} isInside={isInside} onOpenLink={onOpenLink} t={t} />
          {notice && <p className="text-xs text-muted-foreground">{t[notice.text]}</p>}
          {notice?.action === "retry" && <Button onClick={answer.retry}>{t.updateRetry}</Button>}
          {notice?.action === "package" && onPackage && <Button onClick={onPackage}>{t.balloonDownload}</Button>}
        </div>
        {hasControls && (
          <div hidden={!isInside} className="flex min-h-18 shrink-0 flex-wrap content-center items-center justify-between gap-2">
            {tools && <div className="flex w-full min-w-0 items-center gap-2">{tools}</div>}
            {!sameLanguage && <TranslatorPicker backend={backend} saved={saved} onAsking={onAsking} t={t} />}
            {save}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Its box on the screen, without the animation that opens it. */
const boxOf = (menu?: RefObject<HTMLElement | null>) => menu?.current?.parentElement?.getBoundingClientRect() ?? null;

/** The text of a PDF is in the same page: a press in the balloon would undo its selection. */
function keepSelection(event: MouseEvent) {
  const { isCollapsed = true, anchorNode = null } = document.getSelection() ?? {};
  const isList = event.target instanceof Element && event.target.closest("select");
  if (!isCollapsed && !isList && !event.currentTarget.contains(anchorNode)) event.preventDefault();
}
