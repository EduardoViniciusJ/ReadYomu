import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** What floats over the page: popovers and menus. */
export const FLOATING = "rounded-lg border border-border bg-popover text-sm text-popover-foreground animate-born";

export const Popover = PopoverPrimitive.Root;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({ className, ...props }: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content className={cn(FLOATING, "z-20 p-3", className)} {...props} />
    </PopoverPrimitive.Portal>
  );
}
