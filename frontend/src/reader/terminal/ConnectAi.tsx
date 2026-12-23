import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentState, AgentStatus, AiAction, AiAgent, AiAgents, AiSettings } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey, Messages } from "../../i18n";

interface AgentInfo {
  agent: AiAgent;
  name: string;
  /** The official page that explains how to install it. */
  install: string;
  optional?: boolean;
}

/** The main ones first; OpenCode is one more option. */
export const AGENTS: AgentInfo[] = [
  { agent: "claude", name: "Claude Code", install: "https://code.claude.com/docs/en/setup" },
  { agent: "codex", name: "Codex", install: "https://developers.openai.com/codex/cli" },
  { agent: "opencode", name: "OpenCode", install: "https://opencode.ai/docs/", optional: true },
];

const STATE_TEXT: Record<AgentState, MessageKey> = {
  notInstalled: "aiStateNotInstalled",
  needsLogin: "aiStateNeedsLogin",
  ready: "aiStateReady",
  installed: "aiStateInstalled",
};

/** The last check: still running, its answer, or its failure. */
type Check = { kind: "checking" } | { kind: "done"; statuses: AgentStatus[] } | { kind: "failed" };

/** What one row knows of its program. */
type RowState = AgentState | "checking" | "failed";

interface ConnectAiProps {
  backend: AiAgents & { openExternalLink(url: string): Promise<void> };
  bookId: string;
  ai: AiSettings;
  /** Lines can be typed: the shell is running. */
  ready: boolean;
  /** Types the line in the terminal. Only ever called from a click. */
  onType: (line: string) => void;
  t: Messages;
}

/**
 * "Connect your AI": each program the user may have, its state, and buttons that
 * type its own login or start it with the ReadYomu server. The login is always
 * the program's own; the app never asks for nor sees a credential.
 */
export function ConnectAi({ backend, bookId, ai, ready, onType, t }: ConnectAiProps) {
  const [check, setCheck] = useState<Check>({ kind: "checking" });
  const [error, setError] = useState<MessageKey | null>(null);
  const fail = (reason: unknown) => setError(errorKey(reason));
  /** Only the answer of the latest check counts; none after the list closed. */
  const latest = useRef(0);

  const recheck = useCallback(() => {
    const asked = ++latest.current;
    setCheck({ kind: "checking" });
    backend.aiAgentsStatus().then(
      (statuses) => asked === latest.current && setCheck({ kind: "done", statuses }),
      (reason: unknown) => {
        if (asked !== latest.current) return;
        setCheck({ kind: "failed" });
        setError(errorKey(reason));
      },
    );
  }, [backend]);
  useEffect(() => {
    recheck();
    return () => void latest.current++;
  }, [recheck]);
  const checking = check.kind === "checking";
  const rowState = (agent: AiAgent): RowState => {
    if (check.kind !== "done") return check.kind;
    return check.statuses.find((status) => status.agent === agent)?.state ?? "failed";
  };

  const run = (agent: AiAgent, action: AiAction) => {
    setError(null);
    backend.aiAgentCommand(bookId, agent, action).then(onType, fail);
  };
  const savePath = (agent: AiAgent, path: string | null) => {
    setError(null);
    backend.setAiAgentPath(agent, path).then(recheck, fail);
  };

  return (
    <section aria-label={t.connectAi} className="flex flex-col gap-1 rounded-box border border-base-300 p-2 text-sm">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t.connectAi}</h3>
        <button type="button" className="btn btn-ghost btn-xs" disabled={checking} onClick={recheck}>
          {checking ? t.aiChecking : t.aiRecheck}
        </button>
      </header>
      <ul className="flex flex-col divide-y divide-base-300">
        {AGENTS.map((info) => (
          <AgentRow
            key={info.agent}
            info={info}
            state={rowState(info.agent)}
            last={ai.last === info.agent}
            given={ai.paths[info.agent]}
            ready={ready}
            onRun={(action) => run(info.agent, action)}
            onInstall={() => void backend.openExternalLink(info.install).catch(fail)}
            onPath={(path) => savePath(info.agent, path)}
            t={t}
          />
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-error">
          {t[error]}
        </p>
      )}
    </section>
  );
}

interface AgentRowProps {
  info: AgentInfo;
  state: RowState;
  last: boolean;
  given: string | null;
  ready: boolean;
  onRun: (action: AiAction) => void;
  onInstall: () => void;
  onPath: (path: string | null) => void;
  t: Messages;
}

function AgentRow({ info, state, last, given, ready, onRun, onInstall, onPath, t }: AgentRowProps) {
  const installed = state === "needsLogin" || state === "ready" || state === "installed";
  const stateText = state === "checking" ? t.aiChecking : state === "failed" ? t.aiCheckFailed : t[STATE_TEXT[state]];
  const primary = (yes: boolean) => `btn btn-xs${yes ? " btn-primary" : ""}`;
  return (
    <li aria-label={info.name} className="flex flex-col gap-1 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{info.name}</span>
        {info.optional && <span className="badge badge-ghost badge-sm">{t.aiOptional}</span>}
        {last && <span className="badge badge-outline badge-sm">{t.aiLastUsed}</span>}
        <span className="text-base-content/70">{stateText}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {(state === "notInstalled" || state === "failed") && (
          <button type="button" className="btn btn-xs" aria-label={`${t.aiInstall} ${info.name}`} onClick={onInstall}>
            {t.aiInstall}
          </button>
        )}
        {installed && (
          <>
            <button
              type="button"
              className={primary(state === "needsLogin")}
              aria-label={`${t.aiLogin} ${info.name}`}
              disabled={!ready}
              onClick={() => onRun("login")}
            >
              {t.aiLogin}
            </button>
            <button
              type="button"
              className={primary(state !== "needsLogin" && last)}
              aria-label={`${t.aiStart} ${info.name}`}
              disabled={!ready}
              onClick={() => onRun("start")}
            >
              {t.aiStart}
            </button>
          </>
        )}
      </div>
      <PathField name={info.name} given={given} onSave={onPath} t={t} />
    </li>
  );
}

interface PathFieldProps {
  name: string;
  given: string | null;
  onSave: (path: string | null) => void;
  t: Messages;
}

/** Where the program is, for one outside the PATH. Rust checks the path. */
function PathField({ name, given, onSave, t }: PathFieldProps) {
  const [text, setText] = useState(given ?? "");
  useEffect(() => setText(given ?? ""), [given]);
  const path = text.trim();
  return (
    <details open={given !== null}>
      <summary className="cursor-pointer text-xs text-base-content/70">{t.aiPath}</summary>
      <form
        className="flex flex-wrap items-center gap-1 pt-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (path) onSave(path);
        }}
      >
        <input
          className="input input-xs min-w-0 flex-1"
          aria-label={`${t.aiPath} ${name}`}
          value={text}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn btn-xs" disabled={!path || path === given}>
          {t.aiPathSave}
        </button>
        {given !== null && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => onSave(null)}>
            {t.aiPathClear}
          </button>
        )}
      </form>
      <p className="text-xs text-base-content/60">{t.aiPathHint}</p>
    </details>
  );
}
