import * as Popover from "@radix-ui/react-popover";
import { type FormEvent, useState } from "react";
import type { UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { useCloseOnBlur } from "./useCloseOnBlur";

interface ReaderFooterProps {
  /** From 0 to 1; null while the book opens. */
  progress: number | null;
  language: UiLanguage;
  goToOpen: boolean;
  onGoToOpen: (open: boolean) => void;
  onGoTo: (progress: number) => void;
  /** Resolves to whether it was saved. */
  onReadUntilHere: () => Promise<boolean>;
  t: Messages;
}

/** The progress, which also goes to a percentage, and "I have read up to here". */
export function ReaderFooter({ progress, language, goToOpen, onGoToOpen, onGoTo, onReadUntilHere, t }: ReaderFooterProps) {
  // Where the mark was made: moving on offers it again.
  const [markedAt, setMarkedAt] = useState<number | null>(null);
  useCloseOnBlur(goToOpen, onGoToOpen);
  if (progress === null) return <footer className="h-8 shrink-0" />;
  const marked = markedAt === progress;
  const mark = async () => {
    if (await onReadUntilHere()) setMarkedAt(progress);
  };
  const goTo = (percent: number) => {
    onGoToOpen(false);
    onGoTo(percent / 100);
  };
  return (
    <footer className="grid h-8 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2 text-xs text-muted">
      <Popover.Root open={goToOpen} onOpenChange={onGoToOpen} modal={false}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="btn btn-ghost btn-xs col-start-2 font-normal"
            title={`${t.goToPercent} (Ctrl+G)`}
            aria-keyshortcuts="Control+G"
          >
            <span role="status" aria-label={t.progress}>
              {new Intl.NumberFormat(language, { style: "percent" }).format(progress)}
            </span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            aria-label={t.goToPercent}
            side="top"
            sideOffset={4}
            className="z-10 rounded-box border border-base-300 bg-base-200 p-3 text-sm text-base-content shadow-lg"
          >
            <GoToForm start={Math.round(progress * 100)} onGoTo={goTo} t={t} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <button
        type="button"
        className="btn btn-ghost btn-xs justify-self-end font-normal"
        title={t.readUntilHereHint}
        disabled={marked}
        onClick={() => void mark()}
      >
        {marked ? t.readUntilHereDone : t.readUntilHere}
      </button>
    </footer>
  );
}

function GoToForm({ start, onGoTo, t }: { start: number; onGoTo: (percent: number) => void; t: Messages }) {
  const [draft, setDraft] = useState(String(start));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const percent = Number.parseFloat(draft);
    if (Number.isFinite(percent)) onGoTo(Math.min(Math.max(percent, 0), 100));
  };
  return (
    <form noValidate onSubmit={submit}>
      <label className="flex items-center gap-2">
        {t.goToPercent}
        <input
          type="number"
          min={0}
          max={100}
          className="input input-sm w-20 tabular-nums"
          value={draft}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
        />
        %
      </label>
    </form>
  );
}
