import { type KeyboardEvent, type ReactNode, type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { Dialog, DIALOG_BOX } from "../components/ui/dialog";
import { pressed, type Shortcut } from "../keys";
import { cn } from "../lib/utils";

export interface ModalHandle {
  /** Closes the dialog, which gives the focus back to where it was. */
  close(): void;
}

interface ModalProps {
  ref?: Ref<ModalHandle>;
  label: string;
  /** The shortcut that opened it also closes it. */
  toggle: Shortcut;
  onClose: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  className?: string;
  children: ReactNode;
}

/** A native modal dialog. No key pressed in it reaches the shortcuts of the screen below. */
export function Modal({ ref, label, toggle, onClose, onKeyDown, className, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    // StrictMode runs this twice, and an open dialog cannot open again.
    if (element && !element.open) element.showModal();
    // React's autoFocus runs before the dialog shows, and leaves no attribute for it.
    element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  const close = () => {
    dialog.current?.close();
    onClose();
  };
  useImperativeHandle(ref, () => ({ close }));
  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" || pressed(toggle, event)) {
      event.preventDefault();
      close();
    } else onKeyDown?.(event);
  };
  return (
    <Dialog
      ref={dialog}
      aria-label={label}
      onClose={onClose}
      onKeyDown={keyDown}
      // A click outside the box.
      onClick={(event) => event.target === dialog.current && close()}
    >
      <div className={cn(DIALOG_BOX, "relative flex max-h-[85vh] flex-col overflow-hidden", className)}>{children}</div>
    </Dialog>
  );
}
