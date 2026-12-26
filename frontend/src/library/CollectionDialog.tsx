import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Dialog, DIALOG_BOX } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { cn } from "../lib/utils";

/** Rust refuses longer names. */
const MAX_NAME = 100;

interface CollectionDialogProps {
  title: string;
  action: string;
  /** The name it already has; empty for a new one. */
  name: string;
  t: Messages;
  save: (name: string) => Promise<void>;
  onClose: () => void;
}

/** Asks the name of a collection. Every way out goes through `close()`, which gives the focus back. */
export function CollectionDialog({ title, action, name, t, save, onClose }: CollectionDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    const element = dialog.current;
    // StrictMode runs this twice, and an open dialog cannot open again.
    if (element && !element.open) element.showModal();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save(value.trim());
      dialog.current?.close();
    } catch (reason) {
      setError(errorKey(reason));
      setBusy(false);
    }
  };

  return (
    <Dialog ref={dialog} aria-labelledby="collection-title" onClose={onClose}>
      <form className={cn(DIALOG_BOX, "flex flex-col gap-4 p-6")} onSubmit={(event) => void submit(event)}>
        <h2 id="collection-title" className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <label className="flex flex-col gap-2 text-sm">
          {t.collectionName}
          <Input
            type="text"
            autoFocus
            maxLength={MAX_NAME}
            className="w-full"
            aria-invalid={error !== null}
            aria-describedby={error ? "collection-error" : undefined}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {error && (
          <p id="collection-error" role="alert" className="text-sm text-destructive">
            {t[error]}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button variant="default" type="submit" disabled={busy || !value.trim()}>
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
