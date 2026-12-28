import { type ComponentProps, useEffect, useSyncExternalStore } from "react";
import { cn } from "../../lib/utils";

/** The box in the middle of the screen. */
export const DIALOG_BOX = "w-full max-w-md rounded-lg border border-border bg-background text-foreground animate-born";

let open = 0;
const listeners = new Set<() => void>();
const count = (by: 1 | -1) => {
  open += by;
  listeners.forEach((tell) => tell());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether a dialog covers the app, whoever opened it. */
export const useDialogOpen = () => useSyncExternalStore(subscribe, () => open > 0);

/** The browser's own modal dialog: it holds the focus and covers the page without
    locking the scroll, which would need a `<style>` that the CSP blocks. */
export function Dialog({ className, ...props }: ComponentProps<"dialog">) {
  // It is on the screen only while it is open.
  useEffect(() => {
    count(1);
    return () => count(-1);
  }, []);
  return (
    <dialog
      className={cn("fixed inset-0 m-0 size-full max-h-none max-w-none place-items-center bg-transparent p-4 backdrop:bg-black/50 open:grid", className)}
      {...props}
    />
  );
}
