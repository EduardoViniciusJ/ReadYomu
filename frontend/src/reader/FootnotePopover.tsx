import { ChevronDownIcon } from "lucide-react";
import { useMemo } from "react";
import { Button } from "../components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "../components/ui/popover";
import type { Messages } from "../i18n";
import type { ShownFootnote } from "./types";
import { useCloseOnBlur } from "./useCloseOnBlur";

interface FootnotePopoverProps {
  note: ShownFootnote;
  onClose: () => void;
  t: Messages;
}

/** A note of the book over the page. Its text is only text: React writes it, never as markup. */
export function FootnotePopover({ note, onClose, t }: FootnotePopoverProps) {
  const { mark, paragraphs, rect, go } = note;
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => rect } }), [rect]);
  useCloseOnBlur(true, onClose);
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        aria-label={`${t.footnote} ${mark}`}
        side="bottom"
        sideOffset={8}
        collisionPadding={12}
        className="flex max-h-80 w-96 max-w-[calc(100vw-2rem)] flex-col p-0"
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          onClose();
        }}
        onInteractOutside={onClose}
      >
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pt-3 pb-1 font-serif text-base leading-relaxed wrap-anywhere">
          {paragraphs.map((runs, at) => (
            <p key={at}>
              {runs.map(({ text, italic, bold }, run) => (
                <span key={run} className={`${italic ? "italic" : ""} ${bold ? "font-bold" : ""}`}>
                  {text}
                </span>
              ))}
            </p>
          ))}
        </div>
        <div className="flex justify-between gap-2 p-2">
          <Button
            variant="ghost"
            onClick={() => {
              onClose();
              go();
            }}
          >
            <ChevronDownIcon />
            {t.goToNote}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t.close}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
