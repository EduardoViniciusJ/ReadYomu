import { describe, expect, it } from "vitest";
import type { AiAgent } from "../../contracts";
import { planAsk } from "./ask";
import { type Chat, MAX_CHATS } from "./chats";
import type { TerminalSession } from "./session";

let key = 0;
type State = "running" | "ended" | "stopped";
const chat = (agent: AiAgent | null, state: State = "running", busy = false): Chat => ({
  key: ++key,
  agent,
  number: 1,
  session: state === "stopped" ? null : ({ getStatus: () => ({ kind: state }), hasOnlyShell: () => false } as TerminalSession),
  savedId: null,
  busy,
  notice: null,
  error: null,
});

describe("where a request goes", () => {
  it("is typed in the conversation of Claude Code on the screen", () => {
    const [first, shown] = [chat("claude"), chat("claude")];
    expect(planAsk([first, shown], shown, "codex")).toEqual({ kind: "type", chat: shown });
  });

  it("never goes to an open conversation of another program: a new chat takes it", () => {
    for (const agent of ["codex", "opencode"] as const) {
      for (const state of ["running", "ended", "stopped"] as const) {
        const shown = chat(agent, state);
        expect(planAsk([chat("claude"), shown], shown, "claude")).toEqual({ kind: "start", agent });
        expect(planAsk([shown], null, agent)).toEqual({ kind: "start", agent });
      }
    }
  });

  it("without an AI chat on the screen, goes to the program used last", () => {
    const [older, open, shell] = [chat("claude"), chat("claude"), chat(null)];
    expect(planAsk([older, open, shell], shell, "claude")).toEqual({ kind: "type", chat: open });
    expect(planAsk([open, shell], shell, "codex")).toEqual({ kind: "start", agent: "codex" });
    expect(planAsk([], null, "claude")).toEqual({ kind: "start", agent: "claude" });
  });

  it("types nothing in a chat that is stopped, has ended or is being resumed", () => {
    for (const state of ["ended", "stopped"] as const) {
      const shown = chat("claude", state);
      expect(planAsk([shown], shown, null)).toEqual({ kind: "start", agent: "claude" });
    }
    const resuming = chat("claude", "stopped", true);
    expect(planAsk([resuming], resuming, null)).toEqual({ kind: "refuse", why: "askBusy" });
  });

  it("with only plain terminals and no place left, asks to close one: no program can start", () => {
    const shells = Array.from({ length: MAX_CHATS }, () => chat(null));
    expect(planAsk(shells, shells[0] ?? null, null)).toEqual({ kind: "refuse", why: "askChatsFull" });
  });

  it("asks to choose a program when none was ever used", () => {
    expect(planAsk([], null, null)).toEqual({ kind: "refuse", why: "askNoProgram" });
    const shell = chat(null);
    expect(planAsk([shell], shell, null)).toEqual({ kind: "refuse", why: "askNoProgram" });
  });

  it("with every place taken, tells the user instead of closing one", () => {
    const full = Array.from({ length: MAX_CHATS }, () => chat("codex"));
    expect(planAsk(full, full[0] ?? null, null)).toEqual({ kind: "refuse", why: "askChatsFull" });
    // An open conversation takes no new place.
    const open = chat("claude");
    expect(planAsk([...full.slice(1), open], open, null)).toEqual({ kind: "type", chat: open });
  });
});
