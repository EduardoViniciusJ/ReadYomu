import { FileInputIcon, FrameIcon } from "lucide-react";
import { type PointerEvent, useState } from "react";
import { Button } from "../components/ui/button";
import type { Messages } from "../i18n";
import { dragCard } from "./dragCard";
import type { Point } from "./model";

/** In the menu of a selection: a click puts it on the board, a drag chooses where. */
export function PullPassage({ text, onPull, t }: { text: string; onPull: (at?: Point) => void; t: Messages }) {
  return (
    <Button
      variant="ghost"
      className="h-auto min-w-16 flex-col gap-1 px-2 py-1.5 text-xs font-normal [&>svg]:size-5"
      aria-label={t.addToCanvas}
      title={t.pullPassageHint}
      onPointerDown={(event: PointerEvent<HTMLElement>) => dragCard(event, null, text, (_, at) => onPull(at))}
      onClick={() => onPull()}
    >
      <FrameIcon />
      {t.pullPassage}
    </Button>
  );
}

/** In the bar of the board, beside the book. */
export function PullPage({ onPull, t }: { onPull: (at?: Point) => Promise<unknown>; t: Messages }) {
  const [busy, setBusy] = useState(false);
  const pull = (at?: Point) => {
    setBusy(true);
    void onPull(at).finally(() => setBusy(false));
  };
  return (
    <Button
      variant="ghost"
      title={t.pullPageHint}
      disabled={busy}
      onPointerDown={(event: PointerEvent<HTMLElement>) => dragCard(event, null, t.pullPage, (_, at) => pull(at))}
      onClick={() => pull()}
    >
      <FileInputIcon />
      {t.pullPage}
    </Button>
  );
}
