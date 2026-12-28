import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** Also for what is not a `<button>` but looks like one. */
export const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent font-medium whitespace-nowrap transition-colors select-none disabled:cursor-default disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground enabled:hover:bg-primary-hover",
        outline: "border-input bg-background text-foreground enabled:hover:bg-accent data-[state=open]:bg-accent",
        ghost: "enabled:hover:bg-accent enabled:hover:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground",
        destructive: "bg-destructive text-destructive-foreground enabled:hover:bg-destructive/85",
      },
      size: {
        default: "h-9 px-4 text-sm",
        sm: "h-8 px-3 text-sm",
        xs: "h-7 gap-1.5 px-2 text-xs",
        icon: "size-8",
        "icon-xs": "size-7",
      },
      /** Pressed, or the one chosen of a few. */
      chosen: { true: "bg-accent text-accent-foreground" },
    },
    defaultVariants: { variant: "outline", size: "sm" },
  },
);

export type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, chosen, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size, chosen }), className)} {...props} />;
}

/** Buttons that touch, as one. */
export function ButtonGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("inline-flex *:rounded-none *:not-first:border-l-0 *:first:rounded-l-md *:last:rounded-r-md *:focus-visible:z-10", className)}
      {...props}
    />
  );
}
