import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AiSettings, Terminals } from "../../contracts";
import type { Messages } from "../../i18n";
import { canAdoptStyles } from "./adoptedStyle";
import { ConnectAi } from "./ConnectAi";
import { TerminalSession } from "./session";

/** The terminal of the open book, alive until the reader closes. Null until it can exist. */
export function useTerminalSession(backend: Terminals, bookId: string): TerminalSession | null {
  const [session, setSession] = useState<TerminalSession | null>(null);
  useEffect(() => {
    if (!canAdoptStyles(document)) return;
    const created = new TerminalSession(backend, bookId);
    setSession(created);
    return () => created.dispose();
  }, [backend, bookId]);
  return session;
}

interface TerminalPanelProps {
  session: TerminalSession | null;
  backend: Parameters<typeof ConnectAi>[0]["backend"];
  bookId: string;
  ai: AiSettings;
  noticeSeen: boolean;
  onDismissNotice: () => void;
  t: Messages;
}

/** The AI tab: the user's own shell, with the list that connects their AI programs. */
export function TerminalPanel({ session, backend, bookId, ai, noticeSeen, onDismissNotice, t }: TerminalPanelProps) {
  const place = useRef<HTMLDivElement>(null);
  const status = useSyncExternalStore(session?.subscribe ?? noSubscription, session?.getStatus ?? idle);
  useEffect(() => {
    const element = place.current;
    if (!session || !element) return;
    session.attach(element);
    return () => session.detach();
  }, [session]);

  if (!canAdoptStyles(document)) {
    return (
      <p role="alert" className="p-4 text-sm text-error">
        {t.terminalUnsupported}
      </p>
    );
  }
  const running = status.kind === "running";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      {!noticeSeen && (
        <div role="note" className="flex flex-col gap-2 slip animate-born p-3 text-sm">
          <p>{t.terminalNotice}</p>
          <button type="button" className="btn btn-sm self-end" onClick={onDismissNotice}>
            {t.terminalNoticeOk}
          </button>
        </div>
      )}
      <ConnectAi backend={backend} bookId={bookId} ai={ai} ready={running} onType={(line) => session?.type(line)} t={t} />
      {status.kind === "failed" && (
        <p role="alert" className="text-sm text-error">
          {t[status.error]}
        </p>
      )}
      {(status.kind === "ended" || status.kind === "failed") && (
        <p role="status" className="flex items-center gap-2 text-sm">
          {status.kind === "ended" && t.terminalEnded}
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => session?.restart()}>
            {t.terminalRestart}
          </button>
        </p>
      )}
      <div ref={place} role="group" aria-label={t.terminal} className="min-h-0 flex-1 overflow-hidden rounded-xl border border-base-300 bg-base-100" />
    </div>
  );
}

const noSubscription = () => () => {};
const idle = () => IDLE;
const IDLE = { kind: "idle" } as const;
