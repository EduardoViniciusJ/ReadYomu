import { useCallback, useEffect, useState } from "react";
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
  const [statuses, setStatuses] = useState<AgentStatus[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const fail = (reason: unknown) => setError(errorKey(reason));

  const check = useCallback(() => {
    setStatuses(null);
    backend.aiAgentsStatus().then(setStatuses, (reason: unknown) => {
      setStatuses([]);
      setError(errorKey(reason));
    });
  }, [backend]);
  useEffect(check, [check]);

  const run = (agent: AiAgent, action: AiAction) => {
    setError(null);
    backend.aiAgentCommand(bookId, agent, action).then(onType, fail);
  };
  const savePath = (agent: AiAgent, path: string | null) => {
    setError(null);
    backend.setAiAgentPath(agent, path).then(check, fail);
  };

  return (
    <section aria-label={t.connectAi} className="flex flex-col gap-1 rounded-box border border-base-300 p-2 text-sm">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t.connectAi}</h3>
        <button type="button" className="btn btn-ghost btn-xs" disabled={statuses === null} onClick={check}>
          {statuses === null ? t.aiChecking : t.aiRecheck}
        </button>
      </header>
      <ul className="flex flex-col divide-y divide-base-300">
        {AGENTS.map((info) => (
          <AgentRow
            key={info.agent}
            info={info}
            status={statuses?.find(({ agent }) => agent === info.agent)}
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
  /** `undefined` while it is checked. */
  status: AgentStatus | undefined;
  last: boolean;
  given: string | null;
  ready: boolean;
  onRun: (action: AiAction) => void;
  onInstall: () => void;
  onPath: (path: string | null) => void;
  t: Messages;
}

function AgentRow({ info, status, last, given, ready, onRun, onInstall, onPath, t }: AgentRowProps) {
  const state = status?.state;
  const installed = state !== undefined && state !== "notInstalled";
  const primary = (yes: boolean) => `btn btn-xs${yes ? " btn-primary" : ""}`;
  return (
    <li aria-label={info.name} className="flex flex-col gap-1 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{info.name}</span>
        {info.optional && <span className="badge badge-ghost badge-sm">{t.aiOptional}</span>}
        {last && <span className="badge badge-outline badge-sm">{t.aiLastUsed}</span>}
        <span className="text-base-content/70">{state ? t[STATE_TEXT[state]] : t.aiChecking}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {state === "notInstalled" && (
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
