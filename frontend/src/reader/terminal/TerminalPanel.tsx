import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AiSettings, Terminals } from "../../contracts";
import type { Messages } from "../../i18n";
import { FinishedIcon, RefreshIcon, TerminalIcon } from "../../library/icons";
import { canAdoptStyles } from "./adoptedStyle";
import { ChatTabs } from "./ChatTabs";
import { type ChatList, Chats, MAX_CHATS } from "./chats";
import { ConnectAi } from "./ConnectAi";
import type { TerminalSession } from "./session";

/** The chats of the open book, alive until the reader closes. Null until they can exist. */
export function useChats(backend: Terminals, bookId: string): Chats | null {
  const [chats, setChats] = useState<Chats | null>(null);
  useEffect(() => {
    if (!canAdoptStyles(document)) return;
    const created = new Chats(backend, bookId);
    setChats(created);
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
      <p role="alert" className="p-4 text-sm text-error">
        {t.terminalUnsupported}
      </p>
    );
  }
  const canStart = chats !== null && list.chats.length < MAX_CHATS;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chats && list.chats.length > 0 && <ChatTabs chats={chats} list={list} t={t} />}
      {!noticeSeen && <Notice onDismiss={onDismissNotice} t={t} />}
      {list.shown ? (
        <ChatView key={list.shown.key} session={list.shown.session} t={t} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
          <ConnectAi backend={backend} bookId={bookId} ai={ai} ready={canStart} onStart={(agent, line) => chats?.start(agent, line)} t={t} />
          <button type="button" className="btn btn-ghost btn-sm self-start" disabled={!canStart} onClick={() => chats?.start(null)}>
            <TerminalIcon />
            {t.onlyTerminal}
          </button>
        </div>
      )}
    </div>
  );
}

function Notice({ onDismiss, t }: { onDismiss: () => void; t: Messages }) {
  return (
    <div role="note" className="flex flex-col gap-2 border-b border-base-300 p-3 text-sm">
      <p>{t.terminalNotice}</p>
      <button type="button" className="btn btn-sm self-end" onClick={onDismiss}>
        <FinishedIcon />
        {t.terminalNoticeOk}
      </button>
    </div>
  );
}

/** One terminal, in all the room there is. */
function ChatView({ session, t }: { session: TerminalSession; t: Messages }) {
  const place = useRef<HTMLDivElement>(null);
  const status = useSyncExternalStore(session.subscribe, session.getStatus);
  useEffect(() => {
    if (place.current) session.attach(place.current);
    return () => session.detach();
  }, [session]);
  return (
    <>
      {(status.kind === "ended" || status.kind === "failed") && (
        <div className="flex items-center gap-2 border-b border-base-300 px-3 py-1.5 text-sm">
          {status.kind === "failed" ? (
            <p role="alert" className="text-error">
              {t[status.error]}
            </p>
          ) : (
            <p role="status">{t.terminalEnded}</p>
          )}
          <button type="button" className="btn btn-ghost btn-xs ml-auto" onClick={() => session.restart()}>
            <RefreshIcon />
            {t.terminalRestart}
          </button>
        </div>
      )}
      <div ref={place} role="group" aria-label={t.terminal} className="min-h-0 flex-1 overflow-hidden" />
    </>
  );
}

const noSubscription = () => () => {};
const NO_CHATS: ChatList = { chats: [], shown: null };
const noChats = () => NO_CHATS;
