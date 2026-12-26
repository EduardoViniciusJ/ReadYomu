import { useEffect, useRef } from "react";
import type { Messages } from "../i18n";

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
    <dialog ref={dialog} className="modal" aria-labelledby="link-title" aria-describedby="link-text" onClose={onClose}>
      <div className="modal-box border border-input flex flex-col gap-4">
        <h2 id="link-title" className="text-xl font-medium tracking-tight">
          {t.openLinkTitle}
        </h2>
        <p id="link-text" className="text-sm text-muted-foreground">
          {text ?? t.openLinkText}
        </p>
        <p className="max-h-40 overflow-y-auto rounded-md bg-card p-3 text-sm break-all" dir="ltr">
          {url}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus className="btn btn-ghost btn-sm" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="button" className="btn btn-neutral btn-sm" onClick={onOpen}>
            {t.openLink}
          </button>
        </div>
      </div>
    </dialog>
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
