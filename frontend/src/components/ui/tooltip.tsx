import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { type FocusEvent, type ReactElement, useEffect, useState } from "react";
import { flushSync } from "react-dom";

const DELAY = 500;

/** What a button with only an icon does. The button needs its own `aria-label`. */
export function Tooltip({ text, children }: { text: string; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    // Any key closes it. Before the library sees it: an Escape would stop there, and
    // the first one must already close the panel or leave the full screen.
    const close = () => flushSync(() => setOpen(false));
    window.addEventListener("keydown", close, { capture: true });
    return () => window.removeEventListener("keydown", close, { capture: true });
  }, [open]);
  // Getting the focus back from a closed panel is not asking what the button does.
  const onFocus = (event: FocusEvent) => {
    if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
  };
  return (
    <TooltipPrimitive.Provider delayDuration={DELAY} disableHoverableContent>
      <TooltipPrimitive.Root open={open} onOpenChange={setOpen}>
        <TooltipPrimitive.Trigger asChild onFocus={onFocus}>
          {children}
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            sideOffset={6}
            collisionPadding={8}
            className="pointer-events-none z-50 max-w-72 animate-born rounded-md bg-primary px-2.5 py-1.5 text-xs text-balance text-primary-foreground"
          >
            {text}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
