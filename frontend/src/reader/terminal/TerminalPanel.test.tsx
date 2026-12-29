import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

function show(options: { open?: Backend["openTerminal"]; noticeSeen?: boolean; backend?: Backend } = {}) {
  /** By the id of the terminal: 1 is the first one opened. */
  const listeners: TerminalListener[] = [];
  const backend = options.backend ?? sampleBackend(0);
  const calls = {
    open: vi.fn(
      options.open ??
        (async (_bookId: string, _cols: number, _rows: number, next: TerminalListener) => {
          return listeners.push(next);
        }),
    ),
    write: vi.fn(async (_id: number, _data: string) => {}),
    resize: vi.fn(async () => {}),
    close: vi.fn(async (_id: number) => {}),
    dismiss: vi.fn(),
  };
  const terminalBackend: Backend = {
    ...backend,
    openTerminal: calls.open,
    writeTerminal: calls.write,
    resizeTerminal: calls.resize,
    closeTerminal: calls.close,
  };
  const views = { epub: View, txt: View, pdf: View };
  const rendered = render(
    <StrictMode>
      <Reader
        backend={terminalBackend}
        book={book}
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
  const listen = (id = 1) => listeners[id - 1] ?? expect.fail(`terminal ${id} is not open`);
  /** The shell shows its prompt. */
  const prompt = (id = 1) => act(() => listen(id).output(new TextEncoder().encode("ReadYomu › ")));
  return { calls, listen, prompt, unmount: rendered.unmount };
}

const tab = (name: string) => screen.getByRole("tab", { name });
const openAiTab = async () => {
  // A book opens without the panel.
  if (!screen.queryByRole("tab", { name: "IA" })) fireEvent.click(screen.getByRole("button", { name: "Painel lateral" }));
  await act(async () => fireEvent.click(tab("IA")));
};
const click = async (name: string) => act(async () => fireEvent.click(await screen.findByRole("button", { name })));
/** The AI tab, with a shell and no program in it. */
const openShell = async () => {
  await openAiTab();
  await click("Abrir só o terminal");
};
const openChats = () => within(screen.getByRole("list", { name: "Chats abertos" })).getAllByRole("button", { name: /^(?!Fechar)/ });
const term = () => {
  const last = fake.terminals.at(-1);
  if (!last) throw new Error("no terminal");
  return last;
};

describe("terminal in the AI tab", () => {
  it("lets the long name of the shell button break in a narrow panel", async () => {
    show();
    await openAiTab();
    const button = screen.getByRole("button", { name: "Abrir só o terminal" });
    expect(button.classList.contains("whitespace-normal")).toBe(true);
    expect(button.classList.contains("whitespace-nowrap")).toBe(false);
  });

  it("starts no shell by itself; the one the user asks for is of the book, in the size of the panel", async () => {
    const { calls } = show();
    await openAiTab();
    expect(calls.open).not.toHaveBeenCalled();
    await click("Abrir só o terminal");
    expect(calls.open).toHaveBeenCalledTimes(1);
    expect(calls.open).toHaveBeenCalledWith("b1", 60, 20, expect.anything());
    expect(screen.getByRole("group", { name: "Terminal" })).toBeTruthy();
    expect(calls.write).not.toHaveBeenCalled();
  });

  it("types nothing by itself; a click opens a chat, which types the line Rust made once the shell is ready", async () => {
    const { calls, prompt } = show();
    await openAiTab();
    for (const [at, name, typed] of [
      [1, "Iniciar Claude Code", "claude\r"],
      [2, "Entrar Codex", "codex login\r"],
    ] as const) {
      await click(name);
      expect(calls.write).toHaveBeenCalledTimes(at - 1);
      prompt(at);
      expect(calls.write).toHaveBeenLastCalledWith(at, typed);
      prompt(at);
      expect(calls.write).toHaveBeenCalledTimes(at);
      await click("Novo chat");
    }
    expect(screen.queryByText(/gemini/i)).toBeNull();
  });

  it("types the line after a while in a shell with a prompt of its own", async () => {
    const { calls } = show();
    await openAiTab();
    await act(async () => void (await screen.findByRole("button", { name: "Iniciar Claude Code" })));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Iniciar Claude Code" })));
      await act(async () => vi.dynamicImportSettled());
      expect(calls.write).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(4000));
      expect(calls.write).toHaveBeenCalledWith(1, "claude\r");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the whole panel to the chat: the list to connect waits behind +", async () => {
    show();
    await openShell();
    expect(screen.queryByRole("region", { name: "Conectar sua IA" })).toBeNull();
    await click("Novo chat");
    expect(screen.getByRole("region", { name: "Conectar sua IA" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Terminal" })).toBeNull();
  });

  it("keeps several chats, each with its terminal, and shows the chosen one", async () => {
    const { calls } = show();
    await openAiTab();
    for (const name of ["Iniciar Claude Code", "Entrar Codex", "Iniciar Claude Code"]) {
      await click(name);
      await click("Novo chat");
    }
    expect(openChats().map((chat) => chat.textContent)).toEqual(["Claude Code", "Codex", "Claude Code 2"]);
    expect(calls.open).toHaveBeenCalledTimes(3);
    await click("Codex");
    act(() => fake.terminals[1]?.type("oi"));
    expect(calls.write).toHaveBeenLastCalledWith(2, "oi");
    expect(openChats().map((chat) => chat.getAttribute("aria-current"))).toEqual([null, "true", null]);
    expect(calls.close).not.toHaveBeenCalled();
    expect(calls.open).toHaveBeenCalledTimes(3);
  });

  it("brings the chosen tab into view when the strip is full", async () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    try {
      show();
      await openShell();
      await click("Novo chat");
      await click("Abrir só o terminal");
      into.mockClear();
      await click("Terminal");
      expect(into.mock.contexts.map((tab) => (tab as Element).textContent)).toEqual(["Terminal"]);
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("closes one chat and leaves the others; after the last, the list comes back", async () => {
    const { calls } = show();
    await openShell();
    await click("Novo chat");
    await click("Abrir só o terminal");
    await click("Fechar o chat Terminal 2");
    expect(calls.close.mock.calls).toEqual([[2]]);
    expect(openChats().map((chat) => chat.getAttribute("aria-current"))).toEqual(["true"]);
    await click("Fechar o chat Terminal");
    expect(calls.close.mock.calls).toEqual([[2], [1]]);
    expect(screen.queryByRole("list", { name: "Chats abertos" })).toBeNull();
    expect(screen.getByRole("region", { name: "Conectar sua IA" })).toBeTruthy();
  });

  it("stops at six chats", async () => {
    const { calls } = show();
    await openShell();
    for (let chat = 2; chat <= 6; chat++) {
      await click("Novo chat");
      await click("Abrir só o terminal");
    }
    expect(calls.open).toHaveBeenCalledTimes(6);
    expect(screen.getByRole("button", { name: "Feche um chat para abrir outro" }).hasAttribute("disabled")).toBe(true);
    await click("Fechar o chat Terminal 3");
    expect(screen.getByRole("button", { name: "Novo chat" }).hasAttribute("disabled")).toBe(false);
  });

  it("sends what the user types and shows what the shell prints", async () => {
    const { calls, listen } = show();
    await openShell();
    act(() => term().type("ls\r"));
    expect(calls.write).toHaveBeenCalledWith(1, "ls\r");
    const bytes = new TextEncoder().encode("livro.txt\r\n");
    listen().output(bytes);
    expect(term().written).toContain(bytes);
  });

  it("keeps what is typed before the shell has an id, like the reply to the first cursor query", async () => {
    let open: (id: number) => void = () => {};
    const { calls } = show({ open: () => new Promise<number>((resolve) => (open = resolve)) });
    await openShell();
    act(() => term().type("\x1b[1;1R"));
    expect(calls.write).not.toHaveBeenCalled();
    await act(async () => open(4));
    expect(calls.write).toHaveBeenCalledWith(4, "\x1b[1;1R");
  });

  it("follows the size of the panel", async () => {
    const { calls } = show();
    await openShell();
    fake.size = { cols: 100, rows: 30 };
    act(() => observers.forEach((notify) => notify()));
    expect(calls.resize).toHaveBeenCalledWith(1, 100, 30);
    act(() => observers.forEach((notify) => notify()));
    expect(calls.resize).toHaveBeenCalledTimes(1);
  });

  it("keeps the shell when the tab or the panel hides, and ends it when the book closes", async () => {
    const { calls, unmount } = show();
    await openShell();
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

  it("ends every chat when the book closes", async () => {
    const { calls, unmount } = show();
    await openShell();
    await click("Novo chat");
    await click("Abrir só o terminal");
    unmount();
    expect(calls.close.mock.calls).toEqual([[1], [2]]);
    expect(fake.terminals.every((terminal) => terminal.disposed)).toBe(true);
  });

  it("opens the same program again after its shell ended", async () => {
    const { calls, listen, prompt } = show();
    await openAiTab();
    await click("Iniciar Claude Code");
    prompt();
    act(() => listen().exit(0));
    await click("Abrir de novo");
    prompt(2);
    expect(calls.write).toHaveBeenLastCalledWith(2, "claude\r");
  });

  it("brings the tabs back stopped the next time; Continue types the line of that tab", async () => {
    const backend = sampleBackend(0);
    const first = show({ backend });
    await openAiTab();
    await click("Iniciar Claude Code");
    await click("Novo chat");
    await click("Iniciar Claude Code");
    await click("Novo chat");
    await click("Abrir só o terminal");
    first.unmount();

    const command = vi.spyOn(backend, "aiAgentCommand");
    const { calls, prompt } = show({ backend });
    await openAiTab();
    // Only the chats with a conversation: a plain terminal has nothing to go back to.
    expect(openChats().map((chat) => chat.textContent)).toEqual(["Claude Code", "Claude Code 2"]);
    expect(calls.open).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(openChats()[1] ?? expect.fail("no second tab")));
    await click("Continuar");
    prompt();
    const saved = await backend.listAiChats("b1");
    expect(command.mock.calls).toEqual([["b1", "claude", "continue", saved[1]?.id]]);
    expect(calls.write).toHaveBeenCalledWith(1, "claude\r");
    expect(calls.open).toHaveBeenCalledTimes(1);
    await click("Fechar o chat Claude Code");
    expect(await backend.listAiChats("b1")).toEqual([saved[1]]);
  });

  it("says when a tab had no conversation left, until the user closes the notice", async () => {
    const backend = sampleBackend(0);
    const chat = { id: "c1", agent: "claude", number: 1 } as const;
    backend.listAiChats = async () => [chat];
    backend.aiAgentCommand = async () => ({ line: "claude", chat, fresh: true });
    show({ backend });
    await openAiTab();
    await click("Continuar");
    expect(screen.getByRole("status").textContent).toBe("Não há conversa salva nesta aba; começou uma nova.");
    await click("Fechar o aviso");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says when a chat will not come back later", async () => {
    const backend = sampleBackend(0);
    backend.aiAgentCommand = async () => ({ line: "codex", chat: null, fresh: false });
    show({ backend });
    await openAiTab();
    await click("Iniciar Claude Code");
    expect(screen.getByRole("status").textContent).toBe("Esta conversa não poderá ser continuada depois.");
  });

  it("says when the shell ended and opens a new one on request", async () => {
    const { calls, listen } = show();
    await openShell();
    act(() => listen().exit(0));
    expect(screen.getByText("O terminal foi encerrado.")).toBeTruthy();
    expect(calls.close).toHaveBeenCalledWith(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Abrir de novo" })));
    expect(calls.open).toHaveBeenCalledTimes(2);
  });

  it("explains a shell that did not open", async () => {
    show({ open: () => Promise.reject({ code: "terminal_unavailable" }) });
    await openShell();
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível abrir o terminal.");
  });

  it("copies the selection with Ctrl+C and leaves Ctrl+V to the browser's paste", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show();
    await openShell();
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
