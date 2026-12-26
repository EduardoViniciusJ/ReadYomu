import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** The system's own list. One drawn by the page would lock the scroll with an injected
    `<style>`, which the CSP blocks. `className` is for the size. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <select
        className="h-8 w-full min-w-0 cursor-pointer appearance-none truncate rounded-md border border-input bg-background pr-8 pl-2.5 text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50 [&>option]:bg-popover [&>option]:text-popover-foreground"
        {...props}
      />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}
