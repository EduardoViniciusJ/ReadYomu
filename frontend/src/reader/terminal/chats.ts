import type { AgentCommand, AiAction, AiAgent, AiChats, Terminals } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import { planAsk } from "./ask";
import { type Asked, TerminalSession } from "./session";

/** The same limit as in Rust, which refuses one more. */
export const MAX_CHATS = 6;

/** One tab: a terminal of its own, with an AI program or only the shell. */
export interface Chat {
  key: number;
  agent: AiAgent | null;
  /** Tells apart the chats of the same program: 1, 2… */
  number: number;
  /** Null: a tab of another day, which waits for a click to go on. */
  session: TerminalSession | null;
  /** The id of the saved tab; null when the chat cannot be continued later. */
  savedId: string | null;
  /** Rust is making the line that goes back to the conversation. */
  busy: boolean;
  /** What the user must know of this chat. */
  notice: MessageKey | null;
  error: MessageKey | null;
}

export interface ChatList {
  chats: Chat[];
  /** The one on the screen; null shows the list to start another. */
  shown: Chat | null;
  /** The saved tabs could not be read, or one could not be forgotten. */
  error: MessageKey | null;
  /** Rust is making the line of a new chat that starts with a request. */
  asking: boolean;
}

/** The MCP prompt of the skill, as Claude Code names it (StudySkill in crates/domain). */
const EXPLAIN = "/mcp__readyomu__explain_selection";

const ASKED_NOTICES: Record<Asked, MessageKey | null> = {
  sent: null,
  busy: "askBusy",
  narrow: "askNarrow",
  unsent: "askNotSent",
};

const EMPTY: ChatList = { chats: [], shown: null, error: null, asking: false };

/**
 * The chats of an open book. They belong to the reader, not to the panel: hiding
 * the panel keeps them all running, and closing the book ends them. The saved
 * ones come back stopped the next time, each with its conversation.
 */
export class Chats {
  private list = EMPTY;
  private lastKey = 0;
  private disposed = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly backend: Terminals & AiChats,
    private readonly bookId: string,
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getList = () => this.list;

  /** Brings the saved tabs, stopped: nothing runs without a click. */
  async load(): Promise<void> {
    try {
      const saved = await this.backend.listAiChats(this.bookId);
      if (this.disposed) return;
      const { chats, shown } = this.list;
      // A chat started while the list came is already here.
      const missing = saved.filter(({ id }) => !chats.some((chat) => chat.savedId === id));
      // The open ones keep their place; a saved one past the limit waits in the book.
      const stopped: Chat[] = [];
      for (const { id, agent, number } of missing.slice(0, MAX_CHATS - chats.length)) {
        stopped.push(this.create({ agent, number, savedId: id }, [...chats, ...stopped]));
      }
      const all = [...stopped, ...chats];
      this.set({ chats: all, shown: chats.length > 0 ? shown : (all[0] ?? null) });
    } catch (reason) {
      this.set({ error: errorKey(reason) });
    }
  }

  /** Opens a tab with only the shell. */
  startShell(): void {
    this.open({ agent: null, session: new TerminalSession(this.backend, this.bookId) });
  }

  /** Opens a tab where the line, made by Rust, is typed. */
  start(agent: AiAgent, action: AiAction, { line, again, chat }: AgentCommand): void {
    this.open({
      agent,
      number: chat?.number,
      savedId: chat?.id ?? null,
      session: new TerminalSession(this.backend, this.bookId, line, again),
      notice: action === "start" && !chat ? "chatNotSaved" : null,
    });
  }

  /** Goes back to the conversation of a saved tab: stopped, or whose shell ended. */
  async resume({ key }: Chat): Promise<void> {
    const chat = this.find(key);
    if (!chat || chat.busy) return;
    if (!chat.agent || !chat.savedId) return chat.session?.restart();
    this.change(key, { busy: true, error: null, notice: null });
    try {
      // Always a new line: the first one creates the conversation, and works once.
      const { line, chat: saved, fresh } = await this.backend.aiAgentCommand(this.bookId, chat.agent, "continue", chat.savedId);
      // Closed meanwhile, or the whole book.
      if (!this.find(key)) return;
      chat.session?.restart(line);
      const session = chat.session ?? new TerminalSession(this.backend, this.bookId, line);
      this.change(key, { busy: false, session, notice: fresh ? (saved ? "chatFresh" : "chatNotSaved") : null });
    } catch (reason) {
      this.change(key, { busy: false, error: errorKey(reason) });
    }
  }

  /**
   * "Explain with AI": the request goes to the open conversation, or starts a new chat.
   * `last` is the program started last; `reveal` brings the AI tab to the screen.
   */
  async explain(last: AiAgent | null, reveal: () => void): Promise<void> {
    if (this.list.asking) return;
    const plan = planAsk(this.list.chats, this.list.shown, last);
    this.set({ error: null, asking: true });
    if (plan.kind === "type") await this.askIn(plan.chat);
    // Only now: showing the terminal may change its size, and the program would redraw its screen.
    reveal();
    if (plan.kind === "start") await this.startAsking(plan.agent);
    if (plan.kind === "refuse") this.set({ error: plan.why });
    // The message asks to choose a program: the list of them has to be there.
    if (plan.kind === "refuse" && plan.why === "askNoProgram") this.show(null);
    this.set({ asking: false });
  }

  private async askIn({ key, session }: Chat): Promise<void> {
    const asked = (await session?.ask(EXPLAIN)) ?? "busy";
    this.change(key, { notice: ASKED_NOTICES[asked] });
    this.show(this.find(key));
  }

  private async startAsking(agent: AiAgent): Promise<void> {
    try {
      this.start(agent, "start", await this.backend.aiAgentCommand(this.bookId, agent, "start", undefined, "explain_selection"));
    } catch (reason) {
      this.set({ error: errorKey(reason) });
    }
  }

  /** Null shows the list to start another. */
  show(chat: Chat | null): void {
    this.set({ shown: chat && this.find(chat.key) });
  }

  dismissNotice({ key }: Chat): void {
    this.change(key, { notice: null });
  }

  /** Ends the shell and its programs, and forgets the tab. Its neighbor takes the screen. */
  close({ key }: Chat): void {
    const { chats, shown } = this.list;
    const at = chats.findIndex((chat) => chat.key === key);
    const chat = chats[at];
    if (!chat) return;
    const rest = chats.filter((other) => other !== chat);
    this.set({ chats: rest, shown: shown === chat ? (rest[at] ?? rest[at - 1] ?? null) : shown, error: null });
    chat.session?.dispose();
    if (chat.savedId) this.forget(chat.savedId);
  }

  /** The reader closed. The saved tabs stay for the next time. */
  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.list.chats.forEach((chat) => chat.session?.dispose());
    this.list = EMPTY;
  }

  private open(chat: Partial<Chat> & Pick<Chat, "agent">): void {
    // The book closed while Rust made the line: a saved tab waits there.
    if (this.disposed) return;
    if (this.list.chats.length >= MAX_CHATS) {
      // The last place was taken while Rust made the line.
      this.set({ error: "askChatsFull" });
      if (chat.savedId) this.forget(chat.savedId);
      return;
    }
    const created = this.create(chat);
    this.set({ chats: [...this.list.chats, created], shown: created, error: null });
  }

  /** `others` are the tabs whose names are taken. */
  private create({ number = 1, ...chat }: Partial<Chat> & Pick<Chat, "agent">, others = this.list.chats): Chat {
    const base = { session: null, savedId: null, busy: false, notice: null, error: null };
    return { ...base, ...chat, number: freeNumber(others, chat.agent, number), key: ++this.lastKey };
  }

  private forget(savedId: string): void {
    this.backend.forgetAiChat(this.bookId, savedId).catch((reason: unknown) => this.set({ error: errorKey(reason) }));
  }

  private find(key: number): Chat | null {
    return this.list.chats.find((chat) => chat.key === key) ?? null;
  }

  private change(key: number, patch: Partial<Chat>): void {
    const old = this.find(key);
    if (!old) return;
    const changed = { ...old, ...patch };
    const { chats, shown } = this.list;
    this.set({ chats: chats.map((chat) => (chat === old ? changed : chat)), shown: shown === old ? changed : shown });
  }

  private set(patch: Partial<ChatList>): void {
    if (this.disposed) return;
    this.list = { ...this.list, ...patch };
    this.listeners.forEach((listener) => listener());
  }
}

/** A chat that is not saved may already have the number Rust gave. */
function freeNumber(chats: Chat[], agent: AiAgent | null, first: number): number {
  const taken = new Set(chats.filter((chat) => chat.agent === agent).map((chat) => chat.number));
  let number = first;
  while (taken.has(number)) number++;
  return number;
}
