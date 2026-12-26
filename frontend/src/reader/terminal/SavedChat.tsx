import { PlayIcon } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { Messages } from "../../i18n";
import { AgentMark } from "./AgentMark";
import type { Chat } from "./chats";

interface SavedChatProps {
  chat: Chat;
  /** "Claude Code 2". */
  name: string;
  onContinue: () => void;
  t: Messages;
}

/** A tab of another day: its conversation comes back with a click, never alone. */
export function SavedChat({ chat, name, onContinue, t }: SavedChatProps) {
  return (
    <section aria-label={name} className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-sm">
      {chat.agent && <AgentMark agent={chat.agent} name={name} />}
      <p className="text-muted-foreground">{t.chatSaved}</p>
      <Button variant="default" disabled={chat.busy} onClick={onContinue}>
        <PlayIcon />
        {chat.busy ? t.aiStarting : t.chatContinue}
      </Button>
      {chat.error && (
        <p role="alert" className="text-destructive">
          {t[chat.error]}
        </p>
      )}
    </section>
  );
}
