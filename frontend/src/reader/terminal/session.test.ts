import { afterEach, describe, expect, it, vi } from "vitest";
import type { Terminals } from "../../contracts";
import { TerminalSession } from "./session";

/** Set when something imports the terminal library. */
const library = vi.hoisted(() => ({ loaded: false, terminals: 0 }));

vi.mock("@xterm/xterm", () => {
  library.loaded = true;
  return {
    Terminal: class {
      constructor() {
        library.terminals++;
      }
      loadAddon() {}
      open() {}
      onData() {}
      attachCustomKeyEventHandler() {}
      focus() {}
      resize() {}
      dispose() {}
    },
  };
});
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { proposeDimensions = () => ({ cols: 60, rows: 20 }) } }));
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function start() {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  const open = vi.fn(async () => 1);
  const backend: Terminals = {
    openTerminal: open,
    writeTerminal: async () => {},
    resizeTerminal: async () => {},
    closeTerminal: async () => {},
    dismissTerminalNotice: vi.fn(),
  };
  const place = document.body.appendChild(document.createElement("div"));
  return { session: new TerminalSession(backend, "b1"), place, open };
}

describe("terminal library on demand", () => {
  it("loads only when the terminal first shows", async () => {
    const { session, place, open } = start();
    expect(library.loaded).toBe(false);
    session.attach(place);
    await vi.dynamicImportSettled();
    expect(library.loaded).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("starts nothing when the panel hides or the book closes before it loaded", async () => {
    const hidden = start();
    hidden.session.attach(hidden.place);
    hidden.session.detach();
    const closed = start();
    closed.session.attach(closed.place);
    closed.session.dispose();
    const before = library.terminals;
    await vi.dynamicImportSettled();
    expect(library.terminals).toBe(before);
    expect(hidden.open).not.toHaveBeenCalled();
    expect(closed.open).not.toHaveBeenCalled();
  });
});
