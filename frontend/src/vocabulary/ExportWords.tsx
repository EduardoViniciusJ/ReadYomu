import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import type { VocabularyStore } from "./contracts";

type Outcome = { failed: MessageKey } | { count: number } | "busy" | null;

/** Writes the words to a file for Anki: the new ones, or all of them. */
export function ExportWords({ backend, t }: { backend: VocabularyStore; t: Messages }) {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const run = async (onlyNew: boolean) => {
    setOutcome("busy");
    try {
      const count = await backend.exportVocabulary(onlyNew);
      setOutcome(count === null ? null : { count });
    } catch (reason) {
      setOutcome({ failed: errorKey(reason) });
    }
  };
  const busy = outcome === "busy";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <DownloadIcon className="size-4" />
        {t.ankiExport}
      </span>
      <Button size="sm" disabled={busy} onClick={() => void run(true)}>
        {t.ankiNew}
      </Button>
      <Button size="sm" disabled={busy} onClick={() => void run(false)}>
        {t.ankiAll}
      </Button>
      {outcome !== null && outcome !== "busy" && "count" in outcome && (
        <p role="status" className="text-sm">
          {outcome.count === 0 ? t.ankiNothing : t.ankiDone.replace("{count}", String(outcome.count))}
        </p>
      )}
      {outcome !== null && outcome !== "busy" && "failed" in outcome && (
        <p role="alert" className="text-sm text-destructive">
          {t[outcome.failed]}
        </p>
      )}
    </div>
  );
}
