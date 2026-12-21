import type { TerminalListener, Terminals } from "../contracts";

const encoder = new TextEncoder();

/** A terminal that repeats what is typed, in color, to see the panel without Rust. */
export function sampleTerminal(): Omit<Terminals, "dismissTerminalNotice"> {
  let open: { id: number; listener: TerminalListener } | null = null;
  let last = 0;
  const print = (text: string) => open?.listener.output(encoder.encode(text));
  return {
    openTerminal: async (_bookId, cols, rows, listener) => {
      open = { id: ++last, listener };
      print(`\x1b[1;38;2;123;147;255mTerminal de exemplo\x1b[0m (${cols}×${rows})\r\n\x1b[32m$\x1b[0m `);
      return last;
    },
    writeTerminal: async (id, data) => {
      if (open?.id !== id) throw { code: "terminal_not_found" };
      print(data.replaceAll("\r", "\r\n\x1b[32m$\x1b[0m "));
    },
    resizeTerminal: async (id) => {
      if (open?.id !== id) throw { code: "terminal_not_found" };
    },
    closeTerminal: async (id) => {
      if (open?.id !== id) throw { code: "terminal_not_found" };
      open = null;
    },
  };
}
