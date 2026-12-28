import type { AiAgent } from "../../contracts";
import type { MessageKey } from "../../i18n";
import { type Chat, MAX_CHATS } from "./chats";

/** What a click on "Explain with AI" does. */
export type AskPlan =
  /** Types in this open conversation, if its input is free. */
  | { kind: "type"; chat: Chat }
  /** Opens a new chat of the program, with the request on its start line. */
  | { kind: "start"; agent: AiAgent }
  | { kind: "refuse"; why: MessageKey };

/**
 * Only Claude Code takes text in an open conversation: there it goes to the input. In Codex a paste
 * comes as keys, and one of them can approve a permission. `last` is the program started last, for
 * when no AI chat is on the screen.
 */
export function planAsk(chats: Chat[], shown: Chat | null, last: AiAgent | null): AskPlan {
  const agent = shown?.agent ?? last;
  const isFull = chats.length >= MAX_CHATS;
  if (!agent) return { kind: "refuse", why: isFull ? "askChatsFull" : "askNoProgram" };
  if (agent === "claude") {
    if (shown?.busy) return { kind: "refuse", why: "askBusy" };
    // A stopped chat on the screen is not swapped for another one: the request gets its own.
    const open = shown?.agent ? shown : chats.filter((chat) => chat.agent === "claude" && isRunning(chat)).at(-1);
    if (open && isRunning(open)) return { kind: "type", chat: open };
  }
  if (isFull) return { kind: "refuse", why: "askChatsFull" };
  return { kind: "start", agent };
}

/** After the user leaves the program, its shell goes on: that is not a conversation. */
const isRunning = ({ session }: Chat) => session?.getStatus().kind === "running" && !session.hasOnlyShell();
