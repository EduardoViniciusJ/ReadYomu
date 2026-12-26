import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentCommand, AiChats, SavedAiChat, Terminals } from "../../contracts";
import { Chats, MAX_CHATS } from "./chats";

/** Stands in for the terminal: only the lines it was given matter here. */
const sessions = vi.hoisted(() => [] as { lines: (string | undefined)[]; disposed: boolean }[]);
vi.mock("./session", () => ({
  TerminalSession: class {
    lines: (string | undefined)[];
    disposed = false;
    constructor(_backend: unknown, _bookId: string, line?: string) {
      this.lines = [line];
      sessions.push(this);
    }
    restart(line?: string) {
      this.lines.push(line);
    }
    dispose() {
      this.disposed = true;
    }
  },
}));

const CLAUDE: SavedAiChat = { id: "c1", agent: "claude", number: 1 };
const CODEX: SavedAiChat = { id: "x1", agent: "codex", number: 1 };

let backend: { [K in keyof AiChats]: ReturnType<typeof vi.fn<AiChats[K]>> };

beforeEach(() => {
  sessions.length = 0;
  backend = {
    listAiChats: vi.fn<AiChats["listAiChats"]>(async () => [CLAUDE, CODEX]),
    forgetAiChat: vi.fn<AiChats["forgetAiChat"]>(async () => {}),
    aiAgentCommand: vi.fn<AiChats["aiAgentCommand"]>(async (_book, agent, action, id) => ({
      line: `${agent} ${action} ${id}`,
      chat: null,
      fresh: false,
    })),
  };
});
afterEach(() => vi.restoreAllMocks());

const open = () => new Chats(backend as unknown as Terminals & AiChats, "b1");
const loaded = async () => {
  const chats = open();
  await chats.load();
  return chats;
};
const names = (chats: Chats) => chats.getList().chats.map((chat) => `${chat.agent} ${chat.number}`);
const at = (chats: Chats, index: number) => chats.getList().chats[index] ?? expect.fail(`no chat ${index}`);
const command = (line: string, chat: SavedAiChat | null = null): AgentCommand => ({ line, chat, fresh: false });

describe("saved chats", () => {
  it("come back stopped: nothing runs without a click", async () => {
    const chats = await loaded();
    expect(names(chats)).toEqual(["claude 1", "codex 1"]);
    expect(chats.getList().shown).toBe(at(chats, 0));
    expect(chats.getList().chats.every((chat) => chat.session === null)).toBe(true);
    expect(sessions).toHaveLength(0);
    expect(backend.aiAgentCommand).not.toHaveBeenCalled();
  });

  it("each one goes back to its own conversation", async () => {
    const chats = await loaded();
    await chats.resume(at(chats, 1));
    await chats.resume(at(chats, 0));
    expect(backend.aiAgentCommand.mock.calls).toEqual([
      ["b1", "codex", "continue", "x1"],
      ["b1", "claude", "continue", "c1"],
    ]);
    expect(sessions.map(({ lines }) => lines)).toEqual([["codex continue x1"], ["claude continue c1"]]);
    expect(at(chats, 0)).toMatchObject({ busy: false, notice: null, error: null });
  });

  it("a second click while the line is made does nothing", async () => {
    const chats = await loaded();
    const first = chats.resume(at(chats, 0));
    expect(at(chats, 0).busy).toBe(true);
    await chats.resume(at(chats, 0));
    await first;
    expect(backend.aiAgentCommand).toHaveBeenCalledTimes(1);
    expect(sessions).toHaveLength(1);
  });

  it("says when the conversation was gone and a new one started", async () => {
    const chats = await loaded();
    backend.aiAgentCommand.mockResolvedValueOnce({ line: "claude", chat: CLAUDE, fresh: true });
    await chats.resume(at(chats, 0));
    expect(at(chats, 0).notice).toBe("chatFresh");
    chats.dismissNotice(at(chats, 0));
    expect(at(chats, 0).notice).toBeNull();
  });

  it("stay stopped, with the reason, when Rust refuses", async () => {
    const chats = await loaded();
    backend.aiAgentCommand.mockRejectedValueOnce({ code: "ai_not_installed" });
    await chats.resume(at(chats, 0));
    expect(at(chats, 0)).toMatchObject({ session: null, busy: false, error: "errorAiNotInstalled" });
  });

  /** The first line creates the conversation: typed twice, the program refuses it. */
  it("opened again after the shell ended, take a new line that goes back", async () => {
    backend.listAiChats.mockResolvedValueOnce([]);
    const chats = await loaded();
    chats.start("claude", "start", command("claude --session-id", CLAUDE));
    await chats.resume(at(chats, 0));
    expect(backend.aiAgentCommand).toHaveBeenCalledWith("b1", "claude", "continue", "c1");
    expect(sessions.map(({ lines }) => lines)).toEqual([["claude --session-id", "claude continue c1"]]);
  });

  it("a chat that is not saved says so, and opens again as it started", async () => {
    backend.listAiChats.mockResolvedValueOnce([]);
    const chats = await loaded();
    chats.start("codex", "start", command("codex"));
    chats.start("codex", "login", command("codex login"));
    expect(chats.getList().chats.map((chat) => chat.notice)).toEqual(["chatNotSaved", null]);
    await chats.resume(at(chats, 0));
    expect(backend.aiAgentCommand).not.toHaveBeenCalled();
    expect(sessions[0]?.lines).toEqual(["codex", undefined]);
  });

  it("closing a tab forgets it; closing the book keeps the others", async () => {
    const chats = await loaded();
    chats.close(at(chats, 0));
    expect(backend.forgetAiChat.mock.calls).toEqual([["b1", "c1"]]);
    expect(names(chats)).toEqual(["codex 1"]);
    chats.startShell();
    chats.close(at(chats, 1));
    chats.dispose();
    expect(backend.forgetAiChat).toHaveBeenCalledTimes(1);
  });

  it("a tab closed while its line is made starts no shell", async () => {
    const chats = await loaded();
    const going = chats.resume(at(chats, 0));
    chats.close(at(chats, 0));
    await going;
    expect(sessions).toHaveLength(0);
    expect(names(chats)).toEqual(["codex 1"]);
  });

  it("a chat started while the saved ones load is not shown twice", async () => {
    let answer: (saved: SavedAiChat[]) => void = () => {};
    backend.listAiChats.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const chats = open();
    const loading = chats.load();
    chats.start("claude", "start", command("claude", CLAUDE));
    answer([CLAUDE, CODEX]);
    await loading;
    expect(names(chats)).toEqual(["codex 1", "claude 1"]);
    expect(chats.getList().shown).toBe(at(chats, 1));
  });

  it("what opened while the saved ones load counts for the limit and the names", async () => {
    const saved = [1, 2, 3, 4, 5].map((number): SavedAiChat => ({ id: `x${number}`, agent: "codex", number }));
    let answer: (saved: SavedAiChat[]) => void = () => {};
    backend.listAiChats.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const chats = open();
    const loading = chats.load();
    chats.start("codex", "login", command("codex login"));
    chats.startShell();
    answer(saved);
    await loading;
    expect(chats.getList().chats).toHaveLength(MAX_CHATS);
    expect(new Set(names(chats)).size).toBe(MAX_CHATS);
    // Both that already run stay; what did not fit waits in the book.
    expect(sessions.map(({ disposed }) => disposed)).toEqual([false, false]);
    expect(chats.getList().chats.filter((chat) => chat.session)).toHaveLength(2);
    expect(backend.forgetAiChat).not.toHaveBeenCalled();
  });

  it("a tab that lost its conversation and got no other says it is not saved", async () => {
    const chats = await loaded();
    backend.aiAgentCommand.mockResolvedValueOnce({ line: "codex", chat: null, fresh: true });
    await chats.resume(at(chats, 1));
    expect(at(chats, 1).notice).toBe("chatNotSaved");
  });

  it("two tabs never have the same name", async () => {
    const chats = await loaded();
    chats.start("codex", "login", command("codex login"));
    chats.start("codex", "start", command("codex", { id: "x2", agent: "codex", number: 2 }));
    expect(names(chats)).toEqual(["claude 1", "codex 1", "codex 2", "codex 3"]);
  });

  it("past the limit, a tab saved meanwhile is forgotten and the last one stays", async () => {
    backend.listAiChats.mockResolvedValueOnce([]);
    const chats = await loaded();
    for (let count = 0; count < MAX_CHATS; count++) chats.startShell();
    chats.start("claude", "start", command("claude", CLAUDE));
    expect(chats.getList().chats).toHaveLength(MAX_CHATS);
    expect(backend.forgetAiChat).toHaveBeenCalledWith("b1", "c1");
  });

  it("explains a list that could not be read, and still starts chats", async () => {
    backend.listAiChats.mockRejectedValueOnce({ code: "database_error" });
    const chats = await loaded();
    expect(chats.getList().error).toBe("errorDatabase");
    chats.startShell();
    expect(chats.getList().chats).toHaveLength(1);
  });
});
