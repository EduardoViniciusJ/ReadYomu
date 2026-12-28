import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export function Switch({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      className={cn(
        "relative h-4.5 w-8 shrink-0 cursor-pointer appearance-none rounded-full bg-muted-foreground/60 transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-3.5 before:rounded-full before:bg-background before:transition-[left] checked:bg-primary checked:before:left-4 checked:before:bg-primary-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
