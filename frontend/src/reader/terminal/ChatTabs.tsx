import { PlusIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { IconButton } from "../../components/ui/icon-button";
import type { Messages } from "../../i18n";
import { MemoryButton } from "../../memory/MemoryButton";
import { AgentMark } from "./AgentMark";
import { AGENTS } from "./ConnectAi";
import { type Chat, type ChatList, type Chats, MAX_CHATS } from "./chats";

/** A tab of another day, not continued yet, looks fainter. */
const STOPPED = "opacity-60";

function programOf({ agent }: Chat, t: Messages): string {
  return AGENTS.find((info) => info.agent === agent)?.name ?? t.terminal;
}

/** "Claude Code", then "Claude Code 2". */
export function nameOf(chat: Chat, t: Messages): string {
  return chat.number === 1 ? programOf(chat, t) : `${programOf(chat, t)} ${chat.number}`;
}

/** The chosen tab may be past the end of the strip. */
function keepInView(tab: HTMLLIElement | null): void {
  tab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

/** One line above the terminal: the open chats, and "+" for another. */
export function ChatTabs({ chats, list, t }: { chats: Chats; list: ChatList; t: Messages }) {
  const full = list.chats.length >= MAX_CHATS;
  const newChat = full ? t.chatLimit : t.newChat;
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-border p-1.5">
      {/* `relative` keeps the hidden names of the logos in the strip: out of it, they stretch the page. */}
      <ul aria-label={t.chats} className="relative flex min-w-0 gap-1 overflow-x-auto">
        {list.chats.map((chat) => {
          const name = nameOf(chat, t);
          const shown = chat === list.shown;
          return (
            <li
              key={chat.key}
              ref={shown ? keepInView : undefined}
              className={`flex shrink-0 items-center rounded-md ${shown ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60"}`}
            >
              <button
                type="button"
                aria-current={shown ? "true" : undefined}
                className={`flex h-8 cursor-pointer items-center gap-2 pl-2 text-xs font-medium ${chat.session ? "" : STOPPED}`}
                onClick={() => chats.show(chat)}
              >
                {chat.agent ? (
                  <AgentMark agent={chat.agent} name={programOf(chat, t)} small />
                ) : (
                  <>
                    <SquareTerminalIcon />
                    {programOf(chat, t)}
                  </>
                )}
                {chat.number > 1 && <span> {chat.number}</span>}
              </button>
              <IconButton
                size="icon-xs"
                hint={t.closeChat}
                className="mx-0.5"
                aria-label={`${t.closeChat} ${name}`}
                onClick={() => chats.close(chat)}
              >
                <XIcon />
              </IconButton>
            </li>
          );
        })}
      </ul>
      <IconButton
        chosen={!list.shown}
        aria-label={newChat}
        aria-pressed={list.shown === null}
        disabled={full}
        onClick={() => chats.show(null)}
      >
        <PlusIcon />
      </IconButton>
      <MemoryButton iconOnly t={t} />
    </div>
  );
}
