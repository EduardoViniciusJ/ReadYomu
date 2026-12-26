import { useEffect, useRef } from "react";
import { Button } from "../components/ui/button";
import { Dialog, DIALOG_BOX } from "../components/ui/dialog";
import type { Messages } from "../i18n";
import { cn } from "../lib/utils";

interface LinkDialogProps {
  url: string;
  /** Instead of the text about a link of the book. */
  text?: string;
  onOpen: () => void;
  onClose: () => void;
  t: Messages;
}

/** Asks before a web link leaves the app. The address comes from the book, so it is shown whole. */
export function LinkDialog({ url, text, onOpen, onClose, t }: LinkDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    // StrictMode runs this twice, and an open dialog cannot open again.
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <Dialog ref={dialog} aria-labelledby="link-title" aria-describedby="link-text" onClose={onClose}>
      <div className={cn(DIALOG_BOX, "flex flex-col gap-4 p-6")}>
        <h2 id="link-title" className="text-lg font-semibold tracking-tight">
          {t.openLinkTitle}
        </h2>
        <p id="link-text" className="text-sm text-muted-foreground">
          {text ?? t.openLinkText}
        </p>
        <p className="max-h-40 overflow-y-auto rounded-md bg-muted p-3 text-sm break-all" dir="ltr">
          {url}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" autoFocus onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="default" onClick={onOpen}>
            {t.openLink}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The address as the browser would open it, or null if it is not a web link. Rust checks again. */
export function webLink(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
