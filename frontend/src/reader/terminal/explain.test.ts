import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAgent, AiChats, SavedAiChat, TerminalListener, Terminals } from "../../contracts";
import { Chats, MAX_CHATS } from "./chats";
import { QUIET_MS } from "./composer";

vi.mock("@xterm/xterm/css/xterm.css", () => ({}));
const size = vi.hoisted(() => ({ cols: 60, rows: 20 }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { activate() {} dispose() {} proposeDimensions = () => ({ ...size }) } }));

const REQUEST = "/mcp__readyomu__explain_selection";
const PASTED = `\x1b[200~${REQUEST}\x1b[201~`;
const BORDER = "─".repeat(60);
/** The screen of a program: paste on, and its input with this mark and text, cursor at its end. */
const screenWith = (mark: string, text = "") =>
  `\x1b[?2004h\x1b[H\x1b[2J${BORDER}\r\n${mark} ${text}\r\n${BORDER}\x1b[2;${3 + text.length}H`;

let now = 0;
/** What was typed, by terminal: 1 is the first one opened. */
let typed: Record<number, string[]>;
let programs: TerminalListener[];
/** What the program does with what is typed. */
let onType: (id: number, data: string) => void;
let command: ReturnType<typeof vi.fn<AiChats["aiAgentCommand"]>>;
let reveal: ReturnType<typeof vi.fn<() => void>>;

const show = async (id: number, screen: string) => {
  programs[id - 1]?.output(new TextEncoder().encode(screen));
  // The terminal reads what it gets a moment later.
  await new Promise((done) => setTimeout(done, 20));
};

beforeEach(() => {
  now = 10_000;
  size.cols = 60;
  typed = {};
  programs = [];
  onType = () => {};
  reveal = vi.fn<() => void>();
  let saved = 0;
  command = vi.fn<AiChats["aiAgentCommand"]>(async (_book, agent) => {
    const chat: SavedAiChat = { id: `s${++saved}`, agent, number: saved };
    return { line: `${agent} line`, chat, fresh: false };
  });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const backend = (): Terminals & AiChats => ({
  openTerminal: async (_book, _cols, _rows, listener) => programs.push(listener),
  writeTerminal: async (id, data) => {
    (typed[id] ??= []).push(data);
    onType(id, data);
  },
  resizeTerminal: async () => {},
  closeTerminal: async () => {},
  dismissTerminalNotice: vi.fn(),
  listAiChats: async () => [],
  forgetAiChat: async () => {},
  aiAgentCommand: command,
});

/** An open chat of each program, its line typed already. The last one is on the screen. */
async function openChats(...agents: AiAgent[]): Promise<Chats> {
  const chats = new Chats(backend(), "b1");
  for (const [at, agent] of agents.entries()) {
    chats.start(agent, "start", { line: "line", chat: null, fresh: false });
    chats.getList().shown?.session?.attach(document.body.appendChild(document.createElement("div")));
    await vi.waitFor(() => expect(programs).toHaveLength(at + 1), 5000);
    await show(at + 1, "ReadYomu › ");
    await vi.waitFor(() => expect(typed[at + 1]).toEqual(["line\r"]));
  }
  typed = {};
  return chats;
}
/** Claude Code shows what is typed in its input. */
const claudeEchoes = () => (onType = (id, data) => void (data === PASTED && show(id, screenWith("❯", REQUEST))));

describe("Explain with AI", () => {
  it("is sent in the open conversation of Claude Code when its input is free", async () => {
    const chats = await openChats("claude");
    await show(1, screenWith("❯"));
    now += QUIET_MS;
    claudeEchoes();
    await chats.explain("claude", reveal);
    expect(typed).toEqual({ 1: [PASTED, "\r"] });
    expect(command).not.toHaveBeenCalled();
    expect(chats.getList().shown?.notice).toBeNull();
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("types nothing when Claude Code works, asks something or holds a text, and says so", async () => {
    const question = `\x1b[?2004h\x1b[H\x1b[2J${BORDER}\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\x1b[3;2H`;
    for (const [screen, quiet] of [
      [screenWith("❯"), QUIET_MS - 1],
      [question, QUIET_MS],
      [screenWith("❯", "my question"), QUIET_MS],
      ["\x1b[?2004l\x1b[H\x1b[2JReadYomu › claude", QUIET_MS],
    ] as const) {
      const chats = await openChats("claude");
      await show(1, screen);
      now += quiet;
      await chats.explain("claude", reveal);
      expect(typed).toEqual({});
      expect(chats.getList().shown?.notice).toBe("askBusy");
      expect(command).not.toHaveBeenCalled();
      programs = [];
    }
    expect(reveal).toHaveBeenCalledTimes(4);
  });

  it("does not press Enter when the request did not land in the input", async () => {
    const chats = await openChats("claude");
    await show(1, screenWith("❯"));
    now += QUIET_MS;
    // A question opened at the same moment.
    onType = (id) => void show(id, `\x1b[H\x1b[2J Do you want to proceed?\r\n ❯ 1. Yes\x1b[2;2H`);
    await chats.explain("claude", reveal);
    expect(typed).toEqual({ 1: [PASTED] });
    expect(chats.getList().shown?.notice).toBe("askNotSent");
  });

  /** The input on a narrow screen, as Claude Code breaks what is pasted there. */
  const narrowScreen = (text: string) => {
    const border = "─".repeat(size.cols);
    const lines = text.match(new RegExp(`.{1,${size.cols - 4}}`, "g")) ?? [""];
    const cursor = `\x1b[${1 + lines.length};${3 + (lines.at(-1) ?? "").length}H`;
    return `\x1b[?2004h\x1b[H\x1b[2J${border}\r\n❯ ${lines.join("\r\n  ")}\r\n${border}${cursor}`;
  };

  // 34: the panel as it comes, with its strip of icons. 24: the least panel, with the interface at 150%.
  it.each([34, 27, 24])("is sent on a screen of %i columns, where it takes more than one line", async (cols) => {
    size.cols = cols;
    const chats = await openChats("claude");
    await show(1, narrowScreen(""));
    now += QUIET_MS;
    onType = (id, data) => void (data === PASTED && show(id, narrowScreen(REQUEST)));
    await chats.explain("claude", reveal);
    expect(typed).toEqual({ 1: [PASTED, "\r"] });
    expect(chats.getList().shown?.notice).toBeNull();
  });

  it("types nothing on a narrow screen with a draft or a question", async () => {
    size.cols = 34;
    const question = `\x1b[?2004h\x1b[H\x1b[2J${"─".repeat(34)}\r\n Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\x1b[3;2H`;
    for (const screen of [narrowScreen("a draft longer than a line of this screen"), narrowScreen("draft"), question]) {
      const chats = await openChats("claude");
      await show(1, screen);
      now += QUIET_MS;
      await chats.explain("claude", reveal);
      expect(typed).toEqual({});
      expect(chats.getList().shown?.notice).toBe("askBusy");
      programs = [];
    }
  });

  it("asks for a wider panel when the screen is too narrow to read the input", async () => {
    size.cols = 17;
    const chats = await openChats("claude");
    await show(1, narrowScreen(""));
    now += QUIET_MS;
    await chats.explain("claude", reveal);
    expect(typed).toEqual({});
    expect(chats.getList().shown?.notice).toBe("askNarrow");
  });

  const LEFT = "\x1b[?2004l\x1b[H\x1b[2JPS bye\r\nReadYomu › ";

  it("starts a new chat when the user left Claude Code and only the shell is there", async () => {
    const chats = await openChats("claude");
    await show(1, LEFT);
    now += QUIET_MS;
    await chats.explain("claude", reveal);
    expect(typed).toEqual({});
    expect(command.mock.calls).toEqual([["b1", "claude", "start", undefined, "explain_selection"]]);
    expect(chats.getList().chats).toHaveLength(2);
    expect(chats.getList().chats[0]?.notice).not.toBe("askBusy");
  });

  it("without Claude Code there and with every place taken, asks to close one", async () => {
    const chats = await openChats("claude");
    const open = chats.getList().shown;
    for (let n = 1; n < MAX_CHATS; n++) chats.startShell();
    chats.show(open);
    await show(1, LEFT);
    now += QUIET_MS;
    await chats.explain("claude", reveal);
    expect(typed).toEqual({});
    expect(chats.getList()).toMatchObject({ error: "askChatsFull" });
    expect(command).not.toHaveBeenCalled();
  });

  it("does not take a shell with a command on its line, or at work, for an empty one", async () => {
    for (const [screen, quiet] of [
      [`${LEFT}& 'claude.exe'`, QUIET_MS],
      [LEFT, QUIET_MS - 1],
    ] as const) {
      const chats = await openChats("claude");
      await show(1, screen);
      now += quiet;
      await chats.explain("claude", reveal);
      expect(chats.getList().shown?.notice).toBe("askBusy");
      expect(command).not.toHaveBeenCalled();
      programs = [];
    }
  });

  it("says that the last place was taken while the chat started", async () => {
    const chats = new Chats(backend(), "b1");
    for (let n = 1; n < MAX_CHATS; n++) chats.startShell();
    const asked = chats.explain("codex", reveal);
    chats.startShell();
    await asked;
    expect(chats.getList().chats).toHaveLength(MAX_CHATS);
    expect(chats.getList().error).toBe("askChatsFull");
  });

  it("starting again a chat that is not saved does not ask again", async () => {
    const chats = new Chats(backend(), "b1");
    command.mockResolvedValueOnce({ line: "codex ask", again: "codex", chat: null, fresh: false });
    await chats.explain("codex", reveal);
    const chat = chats.getList().shown ?? expect.fail("no chat");
    chat.session?.attach(document.body.appendChild(document.createElement("div")));
    await vi.waitFor(() => expect(programs).toHaveLength(1));
    await show(1, "ReadYomu › ");
    programs[0]?.exit(0);
    await chats.resume(chat);
    await vi.waitFor(() => expect(programs).toHaveLength(2));
    await show(2, "ReadYomu › ");
    expect(typed).toEqual({ 1: ["codex ask\r"], 2: ["codex\r"] });
  });

  it("shows the list of programs when none was used, until one starts", async () => {
    const chats = new Chats(backend(), "b1");
    chats.startShell();
    await chats.explain(null, reveal);
    expect(chats.getList()).toMatchObject({ shown: null, error: "askNoProgram" });
    chats.start("codex", "start", { line: "codex", chat: null, fresh: false });
    expect(chats.getList().error).toBeNull();
  });

  it("never types in an open conversation of Codex or OpenCode, however free it looks", async () => {
    for (const agent of ["codex", "opencode"] as const) {
      for (const mark of ["›", "❯"]) {
        const chats = await openChats(agent);
        await show(1, screenWith(mark));
        now += QUIET_MS;
        await chats.explain("claude", reveal);
        expect(typed).toEqual({});
        expect(command).toHaveBeenLastCalledWith("b1", agent, "start", undefined, "explain_selection");
        expect(chats.getList().chats).toHaveLength(2);
        expect(chats.getList().shown?.savedId).toMatch(/^s/);
        programs = [];
      }
    }
  });

  it("with every place taken, warns and closes nothing", async () => {
    const chats = new Chats(backend(), "b1");
    for (let n = 0; n < MAX_CHATS; n++) chats.start("codex", "start", { line: "codex", chat: null, fresh: false });
    const before = chats.getList().chats;
    await chats.explain("codex", reveal);
    expect(chats.getList()).toMatchObject({ chats: before, error: "askChatsFull" });
    expect(command).not.toHaveBeenCalled();
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("a second click while the chat starts does nothing, and a failure is told", async () => {
    const chats = new Chats(backend(), "b1");
    let fail: (reason: unknown) => void = () => {};
    command.mockImplementationOnce(() => new Promise((_done, no) => (fail = no)));
    const first = chats.explain("codex", reveal);
    expect(chats.getList().asking).toBe(true);
    await chats.explain("codex", reveal);
    expect(command).toHaveBeenCalledTimes(1);
    fail({ code: "ai_not_installed" });
    await first;
    expect(chats.getList()).toMatchObject({ asking: false, chats: [], error: "errorAiNotInstalled" });
    await chats.explain("codex", reveal);
    expect(chats.getList()).toMatchObject({ error: null });
    expect(chats.getList().chats).toHaveLength(1);
  });
});
