import { DownloadIcon, FolderIcon, LogInIcon, PlayIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { MenuButton, MenuItem } from "../../components/ui/menu";
import type { AgentCommand, AgentState, AgentStatus, AiAction, AiAgent, AiAgents, AiSettings } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey, Messages } from "../../i18n";
import { AgentMark } from "./AgentMark";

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

export const STATE_TEXT: Record<AgentState, MessageKey> = {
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
  /** There is room for one more chat. */
  ready: boolean;
  /** Opens a chat that types the line. Only ever called from a click. */
  onStart: (agent: AiAgent, action: AiAction, command: AgentCommand) => void;
  t: Messages;
}

/**
 * "Connect your AI": each program the user may have, its state, and buttons that
 * type its own login or start it with the ReadYomu server. The login is always
 * the program's own; the app never asks for nor sees a credential.
 */
export function ConnectAi({ backend, bookId, ai, ready, onStart, t }: ConnectAiProps) {
  const [check, setCheck] = useState<Check>({ kind: "checking" });
  const [error, setError] = useState<MessageKey | null>(null);
  /** The program whose line Rust is making: Codex takes a few seconds. */
  const [starting, setStarting] = useState<AiAgent | null>(null);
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
    setStarting(agent);
    backend
      .aiAgentCommand(bookId, agent, action)
      .then((command) => onStart(agent, action, command), fail)
      .finally(() => setStarting(null));
  };
  const savePath = (agent: AiAgent, path: string | null) => {
    setError(null);
    backend.setAiAgentPath(agent, path).then(recheck, fail);
  };

  return (
    <section aria-label={t.connectAi} className="flex flex-col gap-2 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{t.connectAi}</h3>
        <Button variant="ghost" size="xs" disabled={checking} onClick={recheck}>
          <RefreshCwIcon />
          {checking ? t.aiChecking : t.aiRecheck}
        </Button>
      </header>
      <ul className="flex flex-col gap-2">
        {AGENTS.map((info) => (
          <AgentRow
            key={info.agent}
            info={info}
            state={rowState(info.agent)}
            last={ai.last === info.agent}
            given={ai.paths[info.agent]}
            ready={ready && starting === null}
            starting={starting === info.agent}
            onRun={(action) => run(info.agent, action)}
            onInstall={() => void backend.openExternalLink(info.install).catch(fail)}
            onPath={(path) => savePath(info.agent, path)}
            t={t}
          />
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-destructive">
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
  starting: boolean;
  onRun: (action: AiAction) => void;
  onInstall: () => void;
  onPath: (path: string | null) => void;
  t: Messages;
}

const STATE_COLOR: Record<RowState, string> = {
  ready: "text-success",
  installed: "text-success",
  needsLogin: "text-foreground",
  notInstalled: "text-muted-foreground",
  checking: "text-muted-foreground",
  failed: "text-destructive",
};

/** One main button, for the next step; the rest is in the menu. */
function AgentRow({ info, state, last, given, ready, starting, onRun, onInstall, onPath, t }: AgentRowProps) {
  const [editingPath, setEditingPath] = useState(false);
  const { agent, name } = info;
  const stateText = state === "checking" ? t.aiChecking : state === "failed" ? t.aiCheckFailed : t[STATE_TEXT[state]];
  const runButton = (action: AiAction, main: boolean) => {
    const text = action === "login" ? t.aiLogin : t.aiStart;
    return (
      <Button
        variant={main ? "default" : "outline"}
        aria-label={`${text} ${name}`}
        disabled={!ready}
        onClick={() => onRun(action)}
      >
        {action === "login" ? <LogInIcon /> : <PlayIcon />}
        {starting && action === "start" ? t.aiStarting : text}
      </Button>
    );
  };
  return (
    <li aria-label={name} className="slip animate-born flex flex-col gap-3 p-2.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <div className="flex-1">
          <p className="flex h-10 items-center">
            <AgentMark agent={agent} name={name} />
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span className={`flex items-center gap-1.5 ${STATE_COLOR[state]}`}>
              {state === "needsLogin" ? <TriangleAlertIcon className="size-3" /> : <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />}
              <span>{stateText}</span>
            </span>
            {info.optional && <Extra text={t.aiOptional} />}
            {last && <Extra text={t.aiLastUsed} />}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(state === "notInstalled" || state === "failed") && (
            <Button aria-label={`${t.aiInstall} ${name}`} onClick={onInstall}>
              <DownloadIcon />
              {t.aiInstall}
            </Button>
          )}
          {/* Whether it has a login is not known: both steps show. */}
          {state === "installed" && runButton("login", false)}
          {(state === "ready" || state === "installed") && runButton("start", true)}
          {state === "needsLogin" && runButton("login", true)}
          <MenuButton
            label={`${t.aiMore} ${name}`}
            title={t.aiMore}
            items={({ menu, afterClose }) => (
              <>
                {state === "ready" && (
                  <MenuItem Icon={LogInIcon} menu={menu} disabled={!ready} onSelect={() => afterClose(() => onRun("login"))}>
                    {t.aiLogin}
                  </MenuItem>
                )}
                {state === "needsLogin" && (
                  <MenuItem Icon={PlayIcon} menu={menu} disabled={!ready} onSelect={() => afterClose(() => onRun("start"))}>
                    {t.aiStart}
                  </MenuItem>
                )}
                <MenuItem Icon={FolderIcon} menu={menu} onSelect={() => afterClose(() => setEditingPath(true))}>
                  {t.aiPath}…
                </MenuItem>
              </>
            )}
          />
        </div>
      </div>
      {(editingPath || given !== null) && (
        <PathField
          name={name}
          given={given}
          focus={editingPath}
          onSave={(path) => {
            if (path === null) setEditingPath(false);
            onPath(path);
          }}
          t={t}
        />
      )}
    </li>
  );
}

function Extra({ text }: { text: string }) {
  return (
    <>
      <span aria-hidden="true">·</span>
      <span>{text}</span>
    </>
  );
}

interface PathFieldProps {
  name: string;
  given: string | null;
  /** The user just asked for it. */
  focus: boolean;
  onSave: (path: string | null) => void;
  t: Messages;
}

/** Where the program is, for one outside the PATH. Rust checks the path. */
export function PathField({ name, given, focus, onSave, t }: PathFieldProps) {
  const [text, setText] = useState(given ?? "");
  useEffect(() => setText(given ?? ""), [given]);
  const path = text.trim();
  return (
    <form
      className="flex animate-born flex-col gap-1.5 border-t border-border pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (path) onSave(path);
      }}
    >
      <span className="text-xs font-medium">{t.aiPath}</span>
      <div className="flex flex-wrap items-center gap-1">
        <Input
          className="min-w-0 flex-1"
          aria-label={`${t.aiPath} ${name}`}
          value={text}
          autoFocus={focus}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" disabled={!path || path === given}>
          {t.aiPathSave}
        </Button>
        {given !== null && (
          <Button variant="ghost" onClick={() => onSave(null)}>
            {t.aiPathClear}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t.aiPathHint}</p>
    </form>
  );
}
