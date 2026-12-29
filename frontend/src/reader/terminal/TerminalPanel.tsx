import { CheckIcon, RefreshCwIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../components/ui/button";
import { IconButton } from "../../components/ui/icon-button";
import type { AiChats, AiSettings, Terminals } from "../../contracts";
import type { Messages } from "../../i18n";
import { MemoryButton } from "../../memory/MemoryButton";
import { canAdoptStyles } from "./adoptedStyle";
import { ChatTabs, nameOf } from "./ChatTabs";
import { type Chat, type ChatList, Chats, MAX_CHATS } from "./chats";
import { ConnectAi } from "./ConnectAi";
import { SavedChat } from "./SavedChat";
import type { TerminalSession } from "./session";

/** The chats of the open book, alive until the reader closes. Null until they can exist. */
export function useChats(backend: Terminals & AiChats, bookId: string): Chats | null {
  const [chats, setChats] = useState<Chats | null>(null);
  useEffect(() => {
    if (!canAdoptStyles(document)) return;
    const created = new Chats(backend, bookId);
    setChats(created);
    void created.load();
    return () => created.dispose();
  }, [backend, bookId]);
  return chats;
}

interface TerminalPanelProps {
  chats: Chats | null;
  backend: Parameters<typeof ConnectAi>[0]["backend"];
  bookId: string;
  ai: AiSettings;
  noticeSeen: boolean;
  onDismissNotice: () => void;
  t: Messages;
}

/** The AI tab: the open chats, one at a time in the whole panel, or the list to start one. */
export function TerminalPanel({ chats, backend, bookId, ai, noticeSeen, onDismissNotice, t }: TerminalPanelProps) {
  const list = useSyncExternalStore(chats?.subscribe ?? noSubscription, chats?.getList ?? noChats);
  if (!canAdoptStyles(document)) {
    return (
      <p role="alert" className="p-4 text-sm text-destructive">
        {t.terminalUnsupported}
      </p>
    );
  }
  const canStart = chats !== null && list.chats.length < MAX_CHATS;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chats && list.chats.length > 0 && <ChatTabs chats={chats} list={list} t={t} />}
      {!noticeSeen && <Notice onDismiss={onDismissNotice} t={t} />}
      {list.error && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-sm text-destructive">
          {t[list.error]}
        </p>
      )}
      {list.asking && (
        <p role="status" className="border-b border-border px-3 py-1.5 text-sm text-muted-foreground">
          {t.aiStarting}
        </p>
      )}
      {chats && list.shown ? (
        <ChatPane key={list.shown.key} chats={chats} chat={list.shown} t={t} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
          <ConnectAi backend={backend} bookId={bookId} ai={ai} ready={canStart} onStart={(agent, action, command) => chats?.start(agent, action, command)} t={t} />
          <Button variant="ghost" className="h-auto max-w-full self-start py-1.5 text-left whitespace-normal" disabled={!canStart} onClick={() => chats?.startShell()}>
            <SquareTerminalIcon />
            {t.onlyTerminal}
          </Button>
          {/* With chats, it is in the line of the tabs. */}
          {list.chats.length === 0 && <MemoryButton t={t} />}
        </div>
      )}
    </div>
  );
}

function Notice({ onDismiss, t }: { onDismiss: () => void; t: Messages }) {
  return (
    <div role="note" className="flex flex-col gap-2 border-b border-border p-3 text-sm">
      <p>{t.terminalNotice}</p>
      <Button className="self-end" onClick={onDismiss}>
        <CheckIcon />
        {t.terminalNoticeOk}
      </Button>
    </div>
  );
}

/** The chosen chat: its terminal, or the button that brings back its conversation. */
function ChatPane({ chats, chat, t }: { chats: Chats; chat: Chat; t: Messages }) {
  const resume = () => void chats.resume(chat);
  if (!chat.session) return <SavedChat chat={chat} name={nameOf(chat, t)} onContinue={resume} t={t} />;
  return (
    <>
      {chat.notice && (
        <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm">
          <p role="status">{t[chat.notice]}</p>
          <IconButton
            size="icon-xs"
            className="ml-auto"
            aria-label={t.chatDismissNotice}
            onClick={() => chats.dismissNotice(chat)}
          >
            <XIcon />
          </IconButton>
        </div>
      )}
      {chat.error && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-sm text-destructive">
          {t[chat.error]}
        </p>
      )}
      <ChatView session={chat.session} busy={chat.busy} onRestart={resume} t={t} />
    </>
  );
}

interface ChatViewProps {
  session: TerminalSession;
  busy: boolean;
  onRestart: () => void;
  t: Messages;
}

/** One terminal, in all the room there is. */
function ChatView({ session, busy, onRestart, t }: ChatViewProps) {
  const place = useRef<HTMLDivElement>(null);
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  useEffect(() => {
    if (place.current) session.attach(place.current);
    return () => session.detach();
  }, [session]);
  return (
    <>
      {(status.kind === "ended" || status.kind === "failed") && (
        <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm">
          {status.kind === "failed" ? (
            <p role="alert" className="text-destructive">
              {t[status.error]}
            </p>
          ) : (
            <p role="status">{t.terminalEnded}</p>
          )}
          <Button variant="ghost" size="xs" className="ml-auto" disabled={busy} onClick={onRestart}>
            <RefreshCwIcon />
            {busy ? t.aiStarting : t.terminalRestart}
          </Button>
        </div>
      )}
      <div ref={place} role="group" aria-label={t.terminal} className="min-h-0 flex-1 overflow-hidden" />
    </>
  );
}

const noSubscription = () => () => {};
const NO_CHATS: ChatList = { chats: [], shown: null, error: null, asking: false };
const noChats = () => NO_CHATS;
