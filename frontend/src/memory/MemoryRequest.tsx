import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import type { UserMemoryItem } from "../contracts";
import type { Messages } from "../i18n";

interface MemoryRequestProps {
  item: UserMemoryItem;
  busy: boolean;
  onKeep: (id: string) => void;
  onDiscard: (id: string) => void;
  /** Other buttons, before these. */
  children?: ReactNode;
  t: Messages;
}

/**
 * What the AI wants to remember about the user, and the two answers. A malicious book may
 * be behind it, so all of the text shows, and the book it came from.
 */
export function MemoryRequest({ item, busy, onKeep, onDiscard, children, t }: MemoryRequestProps) {
  return (
    <div className="flex flex-col gap-3">
      <blockquote className="max-h-48 overflow-y-auto rounded-md border border-border bg-muted p-3 break-words" dir="auto">
        {item.text}
      </blockquote>
      <MemoryOrigin item={item} t={t} />
      <div className="flex flex-wrap justify-end gap-2">
        {children}
        <Button variant="ghost" disabled={busy} aria-label={`${t.memoryDiscard}: ${item.text}`} onClick={() => onDiscard(item.id)}>
          {t.memoryDiscard}
        </Button>
        <Button variant="default" disabled={busy} aria-label={`${t.memoryKeep}: ${item.text}`} onClick={() => onKeep(item.id)}>
          {t.memoryKeep}
        </Button>
      </div>
    </div>
  );
}

export function MemoryOrigin({ item, t }: { item: UserMemoryItem; t: Messages }) {
  if (!item.from) return null;
  return (
    <p className="line-clamp-2 text-xs text-muted-foreground">
      {t.memoryFrom}: <bdi>{item.from}</bdi>
    </p>
  );
}
