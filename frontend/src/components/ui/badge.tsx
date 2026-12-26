import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export function Badge({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn("inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-accent px-2 text-xs font-medium whitespace-nowrap text-accent-foreground", className)}
      {...props}
    />
  );
}
