import type { TerminalListener, Terminals } from "../contracts";

const encoder = new TextEncoder();
const PROMPT = "ReadYomu \u203a ";

/** Terminals that repeat what is typed, to see the panel without Rust. */
export function sampleTerminal(): Omit<Terminals, "dismissTerminalNotice"> {
  const open = new Map<number, TerminalListener>();
  let last = 0;
  const listenerOf = (id: number) => {
    const listener = open.get(id);
    if (!listener) throw { code: "terminal_not_found" };
    return listener;
  };
  return {
    openTerminal: async (_bookId, _cols, _rows, listener) => {
      open.set(++last, listener);
      listener.output(encoder.encode(PROMPT));
      return last;
    },
    writeTerminal: async (id, data) => listenerOf(id).output(encoder.encode(data.replaceAll("\r", `\r\n${PROMPT}`))),
    resizeTerminal: async (id) => void listenerOf(id),
    closeTerminal: async (id) => {
      listenerOf(id);
      open.delete(id);
    },
  };
}
