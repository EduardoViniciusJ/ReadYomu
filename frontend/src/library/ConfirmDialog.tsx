import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type ReactNode, useState } from "react";
import { Button } from "../components/ui/button";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";

interface ConfirmDialogProps {
  title: string;
  /** What is about to go away. */
  name?: string;
  text: string;
  action: string;
  /** `default` when nothing goes away. */
  variant?: "destructive" | "default";
  t: Messages;
  /** The dialog stays open and says why if it fails; otherwise, the caller closes it. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** More choices. */
  children?: ReactNode;
}

/** Asks before something that cannot be undone or needs a yes. Radix puts the first focus on Cancel. */
export function ConfirmDialog({ title, name, text, action, variant = "destructive", t, onConfirm, onClose, children }: ConfirmDialogProps) {
  // Radix only gives the focus back to its own trigger, and this dialog has none.
  const [opener] = useState(() => document.activeElement);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (reason) {
      setError(errorKey(reason));
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialog.Portal>
        {/* Not AlertDialog.Overlay: it locks the scroll with an injected <style>, which the CSP blocks. */}
        <div className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialog.Content
          onCloseAutoFocus={() => opener instanceof HTMLElement && opener.focus()}
          className="fixed inset-0 z-50 m-auto flex h-fit w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-lg border border-border bg-background p-6 text-foreground animate-born"
        >
          <AlertDialog.Title className="text-lg font-semibold tracking-tight">{title}</AlertDialog.Title>
          {name && <p className="line-clamp-2 font-medium break-words">{name}</p>}
          <AlertDialog.Description className="text-sm">{text}</AlertDialog.Description>
          <fieldset disabled={busy} className="contents">
            {children}
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t[error]}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button disabled={busy}>{t.cancel}</Button>
            </AlertDialog.Cancel>
            <Button variant={variant} disabled={busy} onClick={() => void confirm()}>
              {action}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
