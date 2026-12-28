import { RefreshCwIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import type { AgentStatus, AiAgent, AiSettings, AppSnapshot, Backend } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { AgentMark } from "../reader/terminal/AgentMark";
import { AGENTS, PathField, STATE_TEXT } from "../reader/terminal/ConnectAi";
import { SettingsCard } from "./SettingsCard";

interface AiProgramsProps {
  backend: Pick<Backend, "aiAgentsStatus" | "setAiAgentPath">;
  paths: AiSettings["paths"];
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  t: Messages;
}

/** Which programs are on this computer and where. Logging in and starting stay in the reader. */
export function AiPrograms({ backend, paths, save, t }: AiProgramsProps) {
  const [statuses, setStatuses] = useState<AgentStatus[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [checking, setChecking] = useState(true);
  /** Only the answer of the latest check counts; none after the card closed. */
  const latest = useRef(0);
  // The last answer stays while checking, so an open path does not close under the typing.
  const check = useCallback(() => {
    const asked = ++latest.current;
    setChecking(true);
    setError(null);
    const answer = (found: AgentStatus[]) => {
      setStatuses(found);
      setChecking(false);
    };
    backend.aiAgentsStatus().then(
      (found) => asked === latest.current && answer(found),
      (reason: unknown) => {
        if (asked !== latest.current) return;
        answer([]);
        setError(errorKey(reason));
      },
    );
  }, [backend]);
  useEffect(() => {
    check();
    return () => void latest.current++;
  }, [check]);

  const savePath = async (agent: AiAgent, path: string | null) => {
    setError(null);
    let saved = false;
    await save(async () => {
      try {
        const after = await backend.setAiAgentPath(agent, path);
        saved = true;
        return after;
      } catch (reason) {
        setError(errorKey(reason));
        throw reason;
      }
    });
    // A refused path keeps its message and what was typed.
    if (saved) check();
  };
  const stateOf = (agent: AiAgent) => statuses?.find((status) => status.agent === agent)?.state;
  const stateText = (agent: AiAgent) => {
    if (checking || !statuses) return t.aiChecking;
    const state = stateOf(agent);
    return state ? t[STATE_TEXT[state]] : t.aiCheckFailed;
  };

  return (
    <SettingsCard title={t.aiPrograms}>
      {AGENTS.map(({ agent, name }) => (
        <Program
          key={agent}
          agent={agent}
          name={name}
          state={stateText(agent)}
          given={paths[agent]}
          missing={stateOf(agent) === "notInstalled"}
          onSave={(path) => void savePath(agent, path)}
          t={t}
        />
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
        <p role="alert" className="text-destructive">
          {error && t[error]}
        </p>
        <Button variant="ghost" disabled={checking} onClick={check}>
          <RefreshCwIcon />
          {t.aiRecheck}
        </Button>
      </div>
    </SettingsCard>
  );
}

interface ProgramProps {
  agent: AiAgent;
  name: string;
  state: string;
  /** The path the user saved, if any. */
  given: string | null;
  missing: boolean;
  onSave: (path: string | null) => void;
  t: Messages;
}

/** One line per program. The path opens by itself only when it matters. */
function Program({ agent, name, state, given, missing, onSave, t }: ProgramProps) {
  const [asked, setAsked] = useState<boolean | null>(null);
  const open = asked ?? (given !== null || missing);
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-2 py-2.5">
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <span className="mr-auto">
          <AgentMark agent={agent} name={name} />
        </span>
        <span className="text-muted-foreground">{state}</span>
        <Button variant="ghost" aria-expanded={open} aria-label={`${t.aiSetPath}: ${name}`} onClick={() => setAsked(!open)}>
          {t.aiSetPath}
        </Button>
      </div>
      {open && <PathField name={name} given={given} focus={asked === true} onSave={onSave} t={t} />}
    </div>
  );
}
