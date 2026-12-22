import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Terminals } from "../../contracts";
import type { Messages } from "../../i18n";
import { canAdoptStyles } from "./adoptedStyle";
import { type Program, TerminalSession } from "./session";

const BUTTONS: { program: Program; label: "startClaudeCode" | "startCodex" | "startGemini" }[] = [
  { program: "claude", label: "startClaudeCode" },
  { program: "codex", label: "startCodex" },
  { program: "gemini", label: "startGemini" },
];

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
  /** Shows the no-spoiler badge on top. */
  noSpoiler: boolean;
  noticeSeen: boolean;
  onDismissNotice: () => void;
  t: Messages;
}

/** The AI tab: the user's own shell, with buttons that type a program's name. */
export function TerminalPanel({ session, noSpoiler, noticeSeen, onDismissNotice, t }: TerminalPanelProps) {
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
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {noSpoiler && (
        <p role="status" className="badge badge-sm badge-primary self-start" title={t.noSpoilerHint}>
          {t.noSpoiler}
        </p>
      )}
      {!noticeSeen && (
        <div role="note" className="flex flex-col gap-2 rounded-box border border-base-300 p-3 text-sm">
          <p>{t.terminalNotice}</p>
          <button type="button" className="btn btn-sm self-end" onClick={onDismissNotice}>
            {t.terminalNoticeOk}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {BUTTONS.map(({ program, label }) => (
          <button key={program} type="button" className="btn btn-xs" disabled={!running} onClick={() => session?.run(program)}>
            {t[label]}
          </button>
        ))}
      </div>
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
      <div ref={place} role="group" aria-label={t.terminal} className="min-h-0 flex-1 overflow-hidden rounded-box bg-base-200" />
    </div>
  );
}

const noSubscription = () => () => {};
const idle = () => IDLE;
const IDLE = { kind: "idle" } as const;
