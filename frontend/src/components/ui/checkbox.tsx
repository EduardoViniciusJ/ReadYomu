import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      className={cn(
        "grid size-4 shrink-0 cursor-pointer appearance-none place-content-center rounded-sm border border-muted-foreground bg-background before:size-2.5 before:scale-0 before:bg-primary-foreground before:transition-transform before:[clip-path:polygon(14%_44%,0_58%,40%_96%,100%_18%,86%_6%,39%_67%)] checked:border-primary checked:bg-primary checked:before:scale-100 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
