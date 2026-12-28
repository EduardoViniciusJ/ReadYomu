import { type ReactNode, useMemo } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "../components/ui/popover";
import type { Messages } from "../i18n";
import type { NoteText } from "./epub/footnotes";
import type { HoverPreview } from "./useHoverPreview";

interface PreviewPopoverProps {
  rect: DOMRect;
  hover: Pick<HoverPreview<unknown>, "stay" | "out" | "close">;
  children: ReactNode;
  t: Messages;
}

/** What a link of the book points to, over the page. The keyboard stays in the book. */
export function PreviewPopover({ rect, hover, children, t }: PreviewPopoverProps) {
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => rect } }), [rect]);
  const keepFocus = (event: Event) => event.preventDefault();
  return (
    // Not modal: Radix's scroll lock injects a <style>, which the CSP blocks.
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        aria-label={t.linkPreview}
        side="bottom"
        sideOffset={6}
        collisionPadding={12}
        className="w-auto max-w-[calc(100vw-2rem)] overflow-hidden p-0"
        onOpenAutoFocus={keepFocus}
        onCloseAutoFocus={keepFocus}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          hover.close();
        }}
        onInteractOutside={hover.close}
        onMouseEnter={hover.stay}
        onMouseLeave={hover.out}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** Text and image of the book. The text is only text: React writes it, never as markup. */
export function TextPreview({ paragraphs, image }: { paragraphs: NoteText[][]; image: string | null }) {
  return (
    <div className="max-h-80 w-96 max-w-full space-y-2 overflow-y-auto px-4 py-3 font-serif text-base leading-relaxed wrap-anywhere">
      {/* White: drawings of a book with no background count on the paper. */}
      {image && <img src={image} alt="" className="mx-auto max-h-56 max-w-full bg-white object-contain" />}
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
  );
}
