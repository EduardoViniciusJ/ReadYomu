import { Button } from "../../components/ui/button";
import type { Messages } from "../../i18n";

interface RestNoticeProps {
  onRested: () => void;
  onLater: () => void;
  t: Messages;
}

/** In a corner, without taking the focus: the reading goes on until the user answers. */
export function RestNotice({ onRested, onLater, t }: RestNoticeProps) {
  return (
    <div role="status" className="fixed right-4 bottom-14 z-50 flex w-80 flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm text-foreground shadow-lg">
      <p className="font-medium">{t.restDue}</p>
      <p className="text-muted-foreground">{t.restDueHint}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="xs" onClick={onLater}>
          {t.restLater}
        </Button>
        <Button variant="default" size="xs" onClick={onRested}>
          {t.restNow}
        </Button>
      </div>
    </div>
  );
}
