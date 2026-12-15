import type { ImportProgress, ImportStatus, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { CloseIcon } from "./icons";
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
  already_there: "text-warning",
  failed: "text-error",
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
    <section aria-label={t.importing} className="mx-6 mt-4 rounded-box border border-base-300 bg-base-200 p-4">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold">{t.importing}</h2>
        <p className="text-sm text-muted">
          {count(done)} {t.pageOf} {count(files.length)} {t.importDone}
        </p>
        <button
          type="button"
          className="btn btn-square btn-ghost btn-sm ml-auto"
          aria-label={t.close}
          title={t.close}
          disabled={done < files.length}
          onClick={clear}
        >
          <CloseIcon />
        </button>
      </div>
      <progress className="progress progress-primary mt-2 h-1.5 w-full" aria-label={t.importing} value={done} max={files.length} />
      <ul tabIndex={0} aria-label={t.bookFiles} className="mt-3 flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
        {files.map((file) => (
          <li key={file.ticket} className="flex items-baseline justify-between gap-4">
            <span className="min-w-24 flex-1 truncate" title={file.fileName}>
              {file.fileName}
            </span>
            <span className={`min-w-0 text-right text-xs ${COLORS[file.status] ?? "text-muted"}`}>{t[stepOf(file)]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function stepOf({ status, code }: ImportProgress): MessageKey {
  return status === "failed" ? errorKey({ code }) : STEPS[status];
}
