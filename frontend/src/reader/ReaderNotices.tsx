import { Button } from "../components/ui/button";
import type { MessageKey, Messages } from "../i18n";

interface ReaderNoticesProps {
  error: MessageKey | null | undefined;
  /** Null for an error that stays: the book did not open. */
  onErrorRead: (() => void) | null;
  /** The text of a highlight is not in the book anymore. */
  lost: boolean;
  onLostRead: () => void;
  t: Messages;
}

/** What the reader has to say above the book. */
export function ReaderNotices({ error, onErrorRead, lost, onLostRead, t }: ReaderNoticesProps) {
  return (
    <>
      {error && (
        <div className="flex items-center gap-2 border-b border-border px-6 py-2 text-sm">
          <p role="alert" className="text-destructive">
            {t[error]}
          </p>
          {onErrorRead && (
            <Button variant="ghost" size="xs" onClick={onErrorRead}>
              {t.close}
            </Button>
          )}
        </div>
      )}
      {lost && (
        <p role="status" className="flex items-center gap-2 border-b border-border px-6 py-2 text-sm">
          {t.highlightLost}
          <Button variant="ghost" size="xs" onClick={onLostRead}>
            {t.close}
          </Button>
        </p>
      )}
    </>
  );
}
