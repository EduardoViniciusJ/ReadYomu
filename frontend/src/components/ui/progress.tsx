import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** Without a `value`, it only says that something is happening. */
export function Progress({ className, ...props }: ComponentProps<"progress">) {
  return (
    <progress
      className={cn(
        "h-1.5 appearance-none overflow-hidden rounded-full bg-accent indeterminate:animate-pulse indeterminate:bg-muted-foreground [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-success [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-400",
        className,
      )}
      {...props}
    />
  );
}
