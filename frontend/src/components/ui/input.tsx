import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

const FIELD = "rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-50 aria-invalid:border-destructive";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(FIELD, "h-8 min-w-0 px-2.5", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(FIELD, "min-w-0 px-3 py-2", className)} {...props} />;
}

/** A field with an icon in it: the ring goes around both. */
export function InputGroup({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      data-slot="input-group"
      className={cn(
        FIELD,
        "flex h-8 cursor-text items-center gap-2 px-2.5 text-muted-foreground focus-within:text-foreground has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring [&>input]:min-w-0 [&>input]:flex-1 [&>input]:bg-transparent [&>input]:placeholder:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
