import { createContext, type ReactNode, useContext, useState } from "react";
import type { MemoryStore } from "../contracts";
import type { Messages } from "../i18n";
import { MemoryDialog } from "./MemoryDialog";
import { MemoryNotice } from "./MemoryNotice";
import { useMemory } from "./useMemory";

const OpenMemory = createContext<(() => void) | null>(null);

/** Opens the memory; null outside `MemoryCenter`. */
export function useOpenMemory(): (() => void) | null {
  return useContext(OpenMemory);
}

interface MemoryCenterProps {
  backend: MemoryStore;
  /** The book open in the reader. */
  bookId: string | null;
  children: ReactNode;
  /** Other small cards of the same corner, under the one of the memory. */
  notices?: ReactNode;
  t: Messages;
}

/** Around any screen: what the AI asks to remember shows on it, and its buttons open the memory. */
export function MemoryCenter({ backend, bookId, children, notices, t }: MemoryCenterProps) {
  const memory = useMemory(backend, bookId);
  const [open, setOpen] = useState(false);
  /** Requests left for later: they stay in the memory, but do not show here again. */
  const [later, setLater] = useState<string[]>([]);
  const show = () => {
    memory.reload();
    setOpen(true);
  };
  return (
    <OpenMemory value={show}>
      {children}
      {open && <MemoryDialog memory={memory} inBook={bookId !== null} onClose={() => setOpen(false)} t={t} />}
      {/* Over the footer of the reader, which comes and goes under it, and over the bar of the voice. */}
      <div className="fixed bottom-(--corner) left-4 z-40 flex max-h-[calc(100vh-var(--corner)-1rem)] w-80 flex-col gap-3 overflow-y-auto">
        {!open && <MemoryNotice memory={memory} later={later} onLater={(ids) => setLater([...later, ...ids])} onSee={show} t={t} />}
        {notices}
      </div>
    </OpenMemory>
  );
}
