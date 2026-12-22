import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, TerminalListener } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import type { BookViewProps } from "../types";

/** The terminal library draws on a real screen; here it is a stand-in the test drives. */
const fake = vi.hoisted(() => {
  class FakeTerminal {
    written: (string | Uint8Array)[] = [];
    selection = "";
    type: (data: string) => void = () => {};
    keys: (event: KeyboardEvent) => boolean = () => true;
    focused = 0;
    disposed = false;
    constructor() {
      fake.terminals.push(this);
    }
    loadAddon() {}
    open() {}
    onData(listener: (data: string) => void) {
      this.type = listener;
    }
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      this.keys = handler;
    }
    write(data: string | Uint8Array) {
      this.written.push(data);
    }
    focus() {
      this.focused++;
    }
    resize() {}
    reset() {}
    dispose() {
      this.disposed = true;
    }
    hasSelection() {
      return this.selection !== "";
    }
    getSelection() {
      return this.selection;
    }
  }
  return { terminals: [] as FakeTerminal[], FakeTerminal, size: { cols: 60, rows: 20 } };
});

vi.mock("@xterm/xterm", () => ({ Terminal: fake.FakeTerminal }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { proposeDimensions = () => ({ ...fake.size }) } }));
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const book: BookSummary = {
  id: "b1",
  title: "The Salt Road",
  author: null,
  language: "en",
  format: "epub",
  status: "reading",
  progress: 0.1,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

const observers = new Set<() => void>();

beforeEach(() => {
  fake.terminals.length = 0;
  fake.size = { cols: 60, rows: 20 };
  observers.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly notify: () => void) {}
      observe() {
        observers.add(this.notify);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.notify);
      }
    },
  );
  // jsdom has no adopted stylesheets; the app's web engines do.
  Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, value: [] });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (document as Partial<Document>).adoptedStyleSheets;
});

function View({ onReady }: BookViewProps) {
  return (
    <button type="button" onClick={() => onReady([], {} as never)}>
      view
    </button>
  );
}

function show(options: { open?: Backend["openTerminal"]; noticeSeen?: boolean; noSpoiler?: boolean } = {}) {
  let listener: TerminalListener | null = null;
  const backend = sampleBackend(0);
  const calls = {
    open: vi.fn(
      options.open ??
        (async (_bookId: string, _cols: number, _rows: number, next: TerminalListener) => {
          listener = next;
          return 1;
        }),
    ),
    write: vi.fn(async () => {}),
    resize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    dismiss: vi.fn(),
    noSpoiler: vi.fn(async () => {}),
  };
  const terminalBackend: Backend = {
    ...backend,
    openTerminal: calls.open,
    writeTerminal: calls.write,
    resizeTerminal: calls.resize,
    closeTerminal: calls.close,
    setNoSpoiler: calls.noSpoiler,
  };
  const views = { epub: View, txt: View, pdf: View };
  const rendered = render(
    <StrictMode>
      <Reader
        backend={terminalBackend}
        book={{ ...book, noSpoiler: options.noSpoiler ?? false }}
        language="pt-BR"
        t={messages("pt-BR")}
        settings={DEFAULT_READING_SETTINGS}
        onClose={() => {}}
        views={views}
        terminalNoticeSeen={options.noticeSeen ?? true}
        onDismissTerminalNotice={calls.dismiss}
      />
    </StrictMode>,
  );
  const listen = () => {
    if (!listener) throw new Error("not open");
    return listener;
  };
  return { calls, listen, unmount: rendered.unmount };
}

const tab = (name: string) => screen.getByRole("tab", { name });
const openAiTab = () => act(async () => fireEvent.click(tab("IA")));
const term = () => {
  const last = fake.terminals.at(-1);
  if (!last) throw new Error("no terminal");
  return last;
};

describe("terminal in the AI tab", () => {
  it("starts the shell of the book the first time the tab shows, in the size of the panel", async () => {
    const { calls } = show();
    expect(calls.open).not.toHaveBeenCalled();
    await openAiTab();
    expect(calls.open).toHaveBeenCalledTimes(1);
    expect(calls.open).toHaveBeenCalledWith("b1", 60, 20, expect.anything());
    expect(screen.getByRole("group", { name: "Terminal" })).toBeTruthy();
  });

  it("types nothing by itself; each button types its program and Enter", async () => {
    const { calls } = show();
    await openAiTab();
    expect(calls.write).not.toHaveBeenCalled();
    for (const [name, typed] of [
      ["Iniciar Claude Code", "claude\r"],
      ["Iniciar Codex", "codex\r"],
      ["Iniciar Gemini CLI", "gemini\r"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(calls.write).toHaveBeenLastCalledWith(1, typed);
    }
    expect(calls.write).toHaveBeenCalledTimes(3);
  });

  it("sends what the user types and shows what the shell prints", async () => {
    const { calls, listen } = show();
    await openAiTab();
    act(() => term().type("ls\r"));
    expect(calls.write).toHaveBeenCalledWith(1, "ls\r");
    const bytes = new TextEncoder().encode("livro.txt\r\n");
    listen().output(bytes);
    expect(term().written).toContain(bytes);
  });

  it("keeps what is typed before the shell has an id, like the reply to the first cursor query", async () => {
    let open: (id: number) => void = () => {};
    const { calls } = show({ open: () => new Promise<number>((resolve) => (open = resolve)) });
    await openAiTab();
    act(() => term().type("\x1b[1;1R"));
    expect(calls.write).not.toHaveBeenCalled();
    await act(async () => open(4));
    expect(calls.write).toHaveBeenCalledWith(4, "\x1b[1;1R");
  });

  it("follows the size of the panel", async () => {
    const { calls } = show();
    await openAiTab();
    fake.size = { cols: 100, rows: 30 };
    act(() => observers.forEach((notify) => notify()));
    expect(calls.resize).toHaveBeenCalledWith(1, 100, 30);
    act(() => observers.forEach((notify) => notify()));
    expect(calls.resize).toHaveBeenCalledTimes(1);
  });

  it("keeps the shell when the tab or the panel hides, and ends it when the book closes", async () => {
    const { calls, unmount } = show();
    await openAiTab();
    fireEvent.click(tab("Sumário"));
    fireEvent.click(screen.getByRole("button", { name: /painel lateral/i }));
    fireEvent.click(screen.getByRole("button", { name: /painel lateral/i }));
    await openAiTab();
    expect(calls.open).toHaveBeenCalledTimes(1);
    expect(calls.close).not.toHaveBeenCalled();
    unmount();
    expect(calls.close).toHaveBeenCalledWith(1);
    expect(term().disposed).toBe(true);
  });

  it("says when the shell ended and opens a new one on request", async () => {
    const { calls, listen } = show();
    await openAiTab();
    act(() => listen().exit(0));
    expect(screen.getByText("O terminal foi encerrado.")).toBeTruthy();
    expect(calls.close).toHaveBeenCalledWith(1);
    expect(screen.getByRole("button", { name: "Iniciar Codex" }).hasAttribute("disabled")).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Abrir de novo" })));
    expect(calls.open).toHaveBeenCalledTimes(2);
  });

  it("explains a shell that did not open", async () => {
    show({ open: () => Promise.reject({ code: "terminal_unavailable" }) });
    await openAiTab();
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível abrir o terminal.");
  });

  it("copies the selection with Ctrl+C and leaves Ctrl+V to the browser's paste", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show();
    await openAiTab();
    const key = (code: string, shiftKey = false) =>
      term().keys(new KeyboardEvent("keydown", { code, ctrlKey: true, shiftKey, cancelable: true }));
    expect(key("KeyC")).toBe(true);
    expect(writeText).not.toHaveBeenCalled();
    term().selection = "trecho";
    expect(key("KeyC")).toBe(false);
    expect(key("KeyC", true)).toBe(false);
    expect(writeText).toHaveBeenCalledWith("trecho");
    expect(key("KeyV")).toBe(false);
    expect(key("KeyV", true)).toBe(false);
    expect(key("KeyA")).toBe(true);
  });

  it("shows the notice until the user reads it", async () => {
    const { calls } = show({ noticeSeen: false });
    await openAiTab();
    expect(screen.getByRole("note").textContent).toContain("terminal de verdade");
    fireEvent.click(screen.getByRole("button", { name: "Entendi" }));
    expect(calls.dismiss).toHaveBeenCalledTimes(1);
  });

  it("has no notice once read", async () => {
    show({ noticeSeen: true });
    await openAiTab();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("says so on a web engine that cannot show it, and starts no shell", async () => {
    delete (document as Partial<Document>).adoptedStyleSheets;
    const { calls } = show();
    await openAiTab();
    expect(screen.getByRole("alert").textContent).toContain("não consegue mostrar o terminal");
    expect(calls.open).not.toHaveBeenCalled();
  });
});

describe("no-spoiler badge", () => {
  it("shows on top of the AI tab only when the mode is on", async () => {
    show({ noSpoiler: true });
    await openAiTab();
    const badge = screen.getByText("Sem spoiler", { selector: "p" });
    expect(badge.getAttribute("role")).toBe("status");
    cleanup();
    show();
    await openAiTab();
    expect(screen.queryByText("Sem spoiler")).toBeNull();
  });

  it("is turned on and off for the book from the top bar", async () => {
    const { calls } = show();
    await openAiTab();
    const button = screen.getByRole("button", { name: "Sem spoiler" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await act(async () => fireEvent.click(button));
    expect(calls.noSpoiler).toHaveBeenCalledWith("b1", true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Sem spoiler", { selector: "p" })).toBeTruthy();
    await act(async () => fireEvent.click(button));
    expect(calls.noSpoiler).toHaveBeenLastCalledWith("b1", false);
    expect(screen.queryByText("Sem spoiler", { selector: "p" })).toBeNull();
  });
});
