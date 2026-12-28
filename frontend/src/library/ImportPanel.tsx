import { TriangleAlertIcon, XIcon } from "lucide-react";
import { IconButton } from "../components/ui/icon-button";
import { Progress } from "../components/ui/progress";
import type { ImportProgress, ImportStatus, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { type Imports, isDone } from "./useImports";

const STEPS: Record<Exclude<ImportStatus, "failed">, MessageKey> = {
  queued: "importQueued",
  reading: "importReading",
  imported: "importImported",
  already_there: "importAlreadyThere",
  restored: "importRestored",
};
const COLORS: Partial<Record<ImportStatus, string>> = {
  imported: "text-success",
  restored: "text-success",
  already_there: "text-foreground",
  failed: "text-destructive",
};

interface ImportPanelProps {
  imports: Imports;
  language: UiLanguage;
  t: Messages;
}

/** The files being imported, each with its step or why it failed. */
export function ImportPanel({ imports, language, t }: ImportPanelProps) {
  const { files, clear } = imports;
  if (files.length === 0) return null;
  const done = files.filter(isDone).length;
  const count = (value: number) => value.toLocaleString(language);
  return (
    <section aria-label={t.importing} className="tile mb-6 shrink-0 animate-born">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-medium">{t.importing}</h2>
        <p className="text-sm text-muted-foreground">
          {count(done)} {t.pageOf} {count(files.length)} {t.importDone}
        </p>
        <IconButton
          className="ml-auto"
          aria-label={t.close}
          disabled={done < files.length}
          onClick={clear}
        >
          <XIcon />
        </IconButton>
      </div>
      <Progress className="mt-2 w-full" aria-label={t.importing} value={done} max={files.length} />
      <ul tabIndex={0} aria-label={t.bookFiles} className="mt-3 flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
        {files.map((file) => (
          <li key={file.ticket} className="flex items-baseline justify-between gap-4">
            <span className="min-w-24 flex-1 truncate" title={file.fileName}>
              {file.fileName}
            </span>
            <span className={`min-w-0 text-right text-xs ${COLORS[file.status] ?? "text-muted-foreground"}`}>
              {file.status === "already_there" && <TriangleAlertIcon className="mr-1.5 inline size-3.5 align-[-0.15em]" />}
              {t[stepOf(file)]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function stepOf({ status, code }: ImportProgress): MessageKey {
  return status === "failed" ? errorKey({ code }) : STEPS[status];
}
