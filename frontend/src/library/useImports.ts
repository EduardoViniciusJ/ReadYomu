import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, ImportProgress } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import { fileName, isBookFile } from "./files";

export interface Imports {
  /** The last step of each file, in the order they were chosen. */
  files: ImportProgress[];
  /** The whole request was refused. */
  error: MessageKey | null;
  /** Grows each time a book enters the library. */
  version: number;
  start(paths: string[]): void;
  /** Forgets the files that are done. */
  clear(): void;
}

export const isDone = ({ status }: ImportProgress) => status !== "queued" && status !== "reading";
const addsBook = ({ status }: ImportProgress) => status === "imported" || status === "restored";

/** Follows the files being imported. */
export function useImports(backend: Backend): Imports {
  const [files, setFiles] = useState<ImportProgress[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  const [version, setVersion] = useState(0);
  // Files refused here never get a ticket from Rust, whose tickets are positive.
  const refusedTicket = useRef(-1);

  useEffect(() => {
    let active = true;
    const subscription = backend.subscribeImports((step) => {
      if (!active) return;
      setFiles((current) => withStep(current, step));
      if (addsBook(step)) setVersion((count) => count + 1);
    });
    subscription.catch((reason: unknown) => {
      if (active) setError(errorKey(reason));
    });
    return () => {
      active = false;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend]);

  const start = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      const accepted = paths.filter(isBookFile);
      const refused = paths.filter((path) => !isBookFile(path)).map((path) => refusal(path, refusedTicket.current--));
      setError(null);
      setFiles((current) => [...(current.every(isDone) ? [] : current), ...refused]);
      if (accepted.length > 0) backend.importFiles(accepted).catch((reason: unknown) => setError(errorKey(reason)));
    },
    [backend],
  );
  const clear = useCallback(() => setFiles((current) => current.filter((file) => !isDone(file))), []);

  return { files, error, version, start, clear };
}

function withStep(files: ImportProgress[], step: ImportProgress): ImportProgress[] {
  const known = files.some(({ ticket }) => ticket === step.ticket);
  return known ? files.map((file) => (file.ticket === step.ticket ? step : file)) : [...files, step];
}

function refusal(path: string, ticket: number): ImportProgress {
  return { ticket, fileName: fileName(path), status: "failed", bookId: null, code: "unsupported_format", pending: 0 };
}
