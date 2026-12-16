import { useEffect } from "react";

/** A click on the book lands in its iframe, where Radix cannot see it; the window loses the focus. */
export function useCloseOnBlur(open: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [open, setOpen]);
}
