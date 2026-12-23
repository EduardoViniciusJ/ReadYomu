import type { AiAgent, Terminals } from "../../contracts";
import { TerminalSession } from "./session";

/** The same limit as in Rust, which refuses one more. */
export const MAX_CHATS = 6;

/** One tab: a terminal of its own, with an AI program or only the shell. */
export interface Chat {
  key: number;
  agent: AiAgent | null;
  /** Tells apart the chats of the same program: 1, 2… */
  number: number;
  session: TerminalSession;
}

export interface ChatList {
  chats: Chat[];
  /** The one on the screen; null shows the list to start another. */
  shown: Chat | null;
}

/**
 * The chats of an open book. They belong to the reader, not to the panel: hiding
 * the panel keeps them all running, and closing the book ends them.
 */
export class Chats {
  private list: ChatList = { chats: [], shown: null };
  private lastKey = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly backend: Terminals,
    private readonly bookId: string,
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getList = () => this.list;

  /** Opens a tab; `line`, made by Rust, is typed in its shell. */
  start(agent: AiAgent | null, line?: string): void {
    const { chats } = this.list;
    if (chats.length >= MAX_CHATS) return;
    const taken = new Set(chats.filter((chat) => chat.agent === agent).map((chat) => chat.number));
    let number = 1;
    while (taken.has(number)) number++;
    const chat = { key: ++this.lastKey, agent, number, session: new TerminalSession(this.backend, this.bookId, line) };
    this.set([...chats, chat], chat);
  }

  /** Null shows the list to start another. */
  show(chat: Chat | null): void {
    this.set(this.list.chats, chat);
  }

  /** Ends the shell and its programs. Its neighbor takes the screen. */
  close(chat: Chat): void {
    const { chats, shown } = this.list;
    const at = chats.indexOf(chat);
    if (at < 0) return;
    const rest = chats.filter((other) => other !== chat);
    this.set(rest, shown === chat ? (rest[at] ?? rest[at - 1] ?? null) : shown);
    chat.session.dispose();
  }

  /** The reader closed. */
  dispose(): void {
    this.listeners.clear();
    this.list.chats.forEach((chat) => chat.session.dispose());
    this.list = { chats: [], shown: null };
  }

  private set(chats: Chat[], shown: Chat | null): void {
    this.list = { chats, shown };
    this.listeners.forEach((listener) => listener());
  }
}
