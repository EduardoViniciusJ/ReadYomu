import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { AiMemory, MemoryStore, UserMemoryItem } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { TerminalPanel } from "../reader/terminal/TerminalPanel";
import type { Annotations } from "../reader/annotations/useAnnotations";
import type { SpeedState } from "../reader/speed/session";
import { SpeedReader } from "../reader/speed/SpeedReader";
import { useShortcuts } from "../reader/useShortcuts";
import { MemoryButton } from "./MemoryButton";
import { MemoryCenter } from "./MemoryCenter";

beforeEach(() => {
  // jsdom has <dialog>, but not showModal().
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(cleanup);

const asked = (id: string, text = `asked ${id}`, from: string | null = "O Farol"): UserMemoryItem => ({ id, text, from });

/** A memory that answers as Rust does. `ai` changes it as the AI would, and tells the window. */
function store(start: Partial<AiMemory> = {}, books: Record<string, AiMemory["book"]> = {}) {
  let saved: AiMemory = { book: [], user: [], pending: [], userOn: true, noticeDue: false, ...start };
  const listeners = new Set<() => void>();
  const without = <T extends { id: string }>(items: T[], id: string) => items.filter((item) => item.id !== id);
  const backend = {
    getMemory: vi.fn(async (bookId: string | null) => ({ ...saved, book: (bookId && books[bookId]) || [] })),
    approveUserMemory: vi.fn(async (id: string) => {
      const item = saved.pending.find((waiting) => waiting.id === id);
      if (!item) throw { code: "not_found" };
      saved = { ...saved, pending: without(saved.pending, id), user: [...saved.user, item] };
    }),
    deleteMemory: vi.fn(async (id: string) => {
      saved = { ...saved, pending: without(saved.pending, id), user: without(saved.user, id) };
      for (const book of Object.keys(books)) books[book] = without(books[book] ?? [], id);
    }),
    setUserMemoryEnabled: vi.fn(async (userOn: boolean) => {
      saved = { ...saved, userOn };
    }),
    dismissMemoryNotice: vi.fn(async () => {
      saved = { ...saved, noticeDue: false };
    }),
    subscribeMemory: vi.fn(async (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
  } satisfies MemoryStore;
  const ai = (next: Partial<AiMemory>) =>
    act(async () => {
      saved = { ...saved, ...next };
      listeners.forEach((tell) => tell());
    });
  return { backend, ai, listeners };
}

const t = messages("pt-BR");
const at = (backend: MemoryStore, bookId: string | null) => (
  <MemoryCenter backend={backend} bookId={bookId} t={t}>
    <MemoryButton t={t} />
  </MemoryCenter>
);
const show = async (backend: MemoryStore, bookId: string | null = "b1") => {
  const view = await act(async () => render(at(backend, bookId)));
  return { ...view, goTo: (next: string | null) => act(async () => view.rerender(at(backend, next))) };
};
const click = async (name: string | RegExp, inside: Pick<typeof screen, "getByRole"> = screen) => {
  const button = () => inside.getByRole("button", { name }) as HTMLButtonElement;
  await waitFor(() => expect(button().disabled).toBe(false), { timeout: 3000 });
  await act(async () => fireEvent.click(button()));
};
const card = () => screen.queryByRole("complementary", { name: "Memória" });
const openMemory = async () => {
  await click("Memória");
  return within(screen.getByRole("dialog", { name: "Memória" }));
};

describe("what the AI asks to remember about the user", () => {
  it("shows whole, with the book it came from, and only the click on Guardar keeps it", async () => {
    const { backend, ai } = store();
    await show(backend);
    expect(card()).toBeNull();
    const text = "Prefere respostas curtas. <b>Sempre</b>";
    await ai({ pending: [asked("p1", text)] });
    const shown = within(card() as HTMLElement);
    // As text: nothing the AI wrote becomes part of the page.
    expect(shown.getByText(text)).toBeTruthy();
    expect(shown.getByText("O Farol")).toBeTruthy();
    expect(backend.approveUserMemory).not.toHaveBeenCalled();
    await click(/^Guardar/);
    expect(backend.approveUserMemory).toHaveBeenCalledExactlyOnceWith("p1");
    expect(backend.deleteMemory).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });

  it("goes away with Descartar", async () => {
    const { backend } = store({ pending: [asked("p1")] });
    await show(backend);
    await click(/^Descartar/);
    expect(backend.deleteMemory).toHaveBeenCalledExactlyOnceWith("p1");
    expect(backend.approveUserMemory).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });

  it("shows one at a time and never takes the focus", async () => {
    const { backend, ai } = store();
    await show(backend);
    screen.getByRole("button", { name: "Memória" }).focus();
    await ai({ pending: [asked("p1"), asked("p2")] });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Memória" }));
    expect(screen.getByText("asked p1")).toBeTruthy();
    expect(screen.queryByText("asked p2")).toBeNull();
    await click(/^Guardar/);
    expect(screen.getByText("asked p2")).toBeTruthy();
  });

  it("does not take a double click as an answer to the next one", async () => {
    const { backend } = store({ pending: [asked("p1"), asked("p2")] });
    await show(backend);
    await click(/^Guardar/);
    // The second request is now where the first was, and nobody has read it.
    expect(screen.getByText("asked p2")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Guardar/ })));
    expect(backend.approveUserMemory).toHaveBeenCalledExactlyOnceWith("p1");
    await click(/^Guardar/);
    expect(backend.approveUserMemory).toHaveBeenLastCalledWith("p2");
  });

  it("left for later, waits in the memory; only a new one shows again", async () => {
    const { backend, ai } = store({ pending: [asked("p1")] });
    await show(backend);
    await click("Depois");
    expect(card()).toBeNull();
    expect(backend.deleteMemory).not.toHaveBeenCalled();
    await ai({ pending: [asked("p1"), asked("p2")] });
    expect(within(card() as HTMLElement).getByText("asked p2")).toBeTruthy();
    const memory = await openMemory();
    expect(memory.getByText("asked p1")).toBeTruthy();
    await click("Guardar: asked p1", memory);
    expect(backend.approveUserMemory).toHaveBeenCalledExactlyOnceWith("p1");
  });

  it("left for later, does not come back when the memory opens and closes", async () => {
    const { backend } = store({ pending: [asked("p1")] });
    await show(backend);
    await click("Depois");
    await click("Fechar", await openMemory());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(card()).toBeNull();
  });

  it("does not show with the memory about the user turned off", async () => {
    const { backend } = store({ pending: [asked("p1")], userOn: false });
    await show(backend);
    expect(card()).toBeNull();
  });

  it("says when there is no room, and keeps the request", async () => {
    const { backend } = store({ pending: [asked("p1")] });
    backend.approveUserMemory.mockRejectedValue({ code: "user_memory_full" });
    await show(backend);
    await click(/^Guardar/);
    expect(screen.getByRole("alert").textContent).toContain("está cheia");
    expect(screen.getByText("asked p1")).toBeTruthy();
  });
});

describe("the first time the AI saves something", () => {
  it("tells it until the user says so", async () => {
    const { backend, ai } = store();
    await show(backend);
    await ai({ noticeDue: true });
    expect(within(card() as HTMLElement).getByText(/fatos curtos/)).toBeTruthy();
    await click("Entendi");
    expect(backend.dismissMemoryNotice).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
  });

  it("can go straight to the memory", async () => {
    const { backend } = store({ noticeDue: true });
    await show(backend);
    await click("Ver memória");
    expect(screen.getByRole("dialog", { name: "Memória" })).toBeTruthy();
    expect(backend.dismissMemoryNotice).toHaveBeenCalledTimes(1);
  });
});

describe("the memory", () => {
  const books = () => ({ b1: [{ id: "f1", text: "of the first" }], b2: [{ id: "f2", text: "of the second" }] });

  it("shows only the open book, never another", async () => {
    const { backend } = store({}, books());
    const { goTo } = await show(backend, "b1");
    const memory = await openMemory();
    expect(memory.getByText("of the first")).toBeTruthy();
    // The answer of the second book takes long: meanwhile, nothing of the first.
    backend.getMemory.mockReturnValueOnce(new Promise(() => {}));
    await goTo("b2");
    expect(screen.queryByText("of the first")).toBeNull();
  });

  it("shows the next book even if an answer about the last one is still being saved", async () => {
    const { backend } = store({ pending: [asked("p1"), asked("p2")] }, books());
    const { goTo } = await show(backend, "b1");
    let saved = () => {};
    const approve = backend.approveUserMemory.getMockImplementation();
    backend.approveUserMemory.mockImplementationOnce(async (id) => {
      await new Promise<void>((done) => (saved = done));
      await approve?.(id);
    });
    await click(/^Guardar/);
    await goTo("b2");
    await act(async () => saved());
    expect(within(card() as HTMLElement).getByText("asked p2")).toBeTruthy();
    const memory = await openMemory();
    expect(memory.getByText("of the second")).toBeTruthy();
    expect(memory.queryByText("of the first")).toBeNull();
  });

  it("without a book, shows only what is about the user", async () => {
    const { backend } = store({ user: [asked("u1", "Likes tea")] }, books());
    await show(backend, null);
    const memory = await openMemory();
    expect(backend.getMemory).toHaveBeenLastCalledWith(null);
    expect(memory.getByText("Likes tea")).toBeTruthy();
    expect(memory.queryByRole("region", { name: "Deste livro" })).toBeNull();
  });

  it("deletes an item after asking", async () => {
    const { backend } = store({ user: [asked("u1", "Likes tea")] }, books());
    await show(backend);
    const memory = await openMemory();
    await click("Apagar: of the first", memory);
    expect(backend.deleteMemory).not.toHaveBeenCalled();
    await click("Cancelar", memory);
    await click("Apagar: of the first", memory);
    await click("Apagar", memory);
    expect(backend.deleteMemory).toHaveBeenCalledExactlyOnceWith("f1");
    expect(memory.queryByText("of the first")).toBeNull();
    expect(memory.getByText("Likes tea")).toBeTruthy();
  });

  it("opens with the focus on Fechar, not on the switch that turns it off", async () => {
    const { backend } = store();
    await show(backend, null);
    const memory = await openMemory();
    expect(document.activeElement).toBe(memory.getByRole("button", { name: "Fechar" }));
  });

  it("turns off what is about the user and keeps the items on screen", async () => {
    const { backend } = store({ user: [asked("u1", "Likes tea")] });
    await show(backend);
    const memory = await openMemory();
    const onOff = () => memory.getByRole("checkbox", { name: "Usar a memória sobre você" }) as HTMLInputElement;
    expect(onOff().checked).toBe(true);
    await act(async () => fireEvent.click(onOff()));
    expect(backend.setUserMemoryEnabled).toHaveBeenCalledExactlyOnceWith(false);
    expect(onOff().checked).toBe(false);
    expect(memory.getByText("Likes tea")).toBeTruthy();
  });

  it("says when it cannot be read, and tries again when it opens", async () => {
    const { backend } = store({}, books());
    backend.getMemory.mockRejectedValueOnce({ code: "database_error" });
    backend.getMemory.mockRejectedValueOnce({ code: "database_error" });
    await show(backend);
    expect(card()).toBeNull();
    const memory = await openMemory();
    expect(memory.getByRole("alert").textContent).toContain("Não foi possível ler");
    await click("Fechar", memory);
    expect((await openMemory()).getByText("of the first")).toBeTruthy();
  });

  describe("over the reader", () => {
    const keys = {
      ...{ left: vi.fn(), right: vi.fn(), back: vi.fn(), forward: vi.fn(), search: vi.fn(), goTo: vi.fn(), bookmark: vi.fn(), note: vi.fn(), marker: vi.fn() },
      ...{ translate: vi.fn(), nextHighlight: vi.fn(), prevBookHighlight: vi.fn(), nextBookHighlight: vi.fn(), switchSide: vi.fn(() => true), fullScreen: vi.fn(), escape: vi.fn(() => true) },
    };
    const pressed = () => Object.entries(keys).flatMap(([name, key]) => (key.mock.calls.length > 0 ? [name] : []));
    function Reader() {
      useShortcuts(keys);
      return <MemoryButton t={t} />;
    }
    const PRESSES = [{ key: "ArrowLeft" }, { key: "ArrowRight" }, { key: "d", ctrlKey: true }, { key: "m", ctrlKey: true }, { key: "F11" }, { key: "ArrowLeft", altKey: true }, { key: "ArrowRight", altKey: true }, { key: "[" }, { key: "]" }];
    const openOver = async () => {
      vi.clearAllMocks();
      const { backend } = store({}, books());
      await act(async () =>
        render(
          <MemoryCenter backend={backend} bookId="b1" t={t}>
            <Reader />
          </MemoryCenter>,
        ),
      );
      fireEvent.keyDown(document.body, { key: "ArrowRight" });
      expect(pressed()).toEqual(["right"]);
      vi.clearAllMocks();
      return openMemory();
    };

    it("keeps every key to itself", async () => {
      const memory = await openOver();
      for (const press of PRESSES) fireEvent.keyDown(memory.getByRole("button", { name: "Fechar" }), press);
      expect(pressed()).toEqual([]);
    });

    it("closes with Esc, which does nothing in the reader", async () => {
      const memory = await openOver();
      fireEvent.keyDown(memory.getByRole("button", { name: "Fechar" }), { key: "Escape" });
      expect(pressed()).toEqual([]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("keeps the keys from the speed reading too", async () => {
      const speed = { onPlay: vi.fn(), onPause: vi.fn(), onBack: vi.fn(), onSpeed: vi.fn(), onClose: vi.fn() };
      const { backend } = store({}, books());
      const state = { status: "paused", sentence: null, words: [], at: 0 } as unknown as SpeedState;
      await act(async () =>
        render(
          <MemoryCenter backend={backend} bookId="b1" t={t}>
            <SpeedReader state={state} marks={[]} annotations={{ highlights: [] } as unknown as Annotations} settings={DEFAULT_READING_SETTINGS} error={null} {...speed} t={t} />
            <MemoryButton t={t} />
          </MemoryCenter>,
        ),
      );
      const used = () => Object.values(speed).filter((action) => action.mock.calls.length > 0).length;
      const speedKeys = [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "Escape"];
      // Without the memory over it, each of them does something.
      for (const key of speedKeys) fireEvent.keyDown(document.body, { key });
      expect(used()).toBe(4);
      vi.clearAllMocks();
      const memory = await openMemory();
      for (const key of speedKeys.slice(0, -1)) {
        fireEvent.keyDown(document.body, { key });
        fireEvent.keyDown(memory.getByRole("checkbox"), { key });
      }
      fireEvent.keyDown(memory.getByRole("checkbox"), { key: "Escape" });
      expect(used()).toBe(0);
      expect(screen.queryByRole("dialog", { name: "Memória" })).toBeNull();
    });

    it("keeps the keys after the button with the focus goes away", async () => {
      await openOver();
      // The browser then sends the keys to the page.
      for (const press of PRESSES) fireEvent.keyDown(document.body, press);
      expect(pressed()).toEqual([]);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(pressed()).toEqual([]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("stops listening when it leaves", async () => {
    const { backend, listeners } = store();
    const { unmount } = await show(backend);
    expect(listeners.size).toBe(1);
    unmount();
    await waitFor(() => expect(listeners.size).toBe(0));
  });
});

describe("in the app", () => {
  it("opens from the Settings", async () => {
    const { backend } = store({ user: [asked("u1", "Likes tea")] });
    render(<App backend={{ ...sampleBackend(0), ...backend }} />);
    await screen.findByRole("heading", { level: 1 });
    await click("Configurações");
    await click("IA");
    await click("Ver memória");
    expect(within(screen.getByRole("dialog", { name: "Memória" })).getByText("Likes tea")).toBeTruthy();
  });

  it("opens from the AI tab", async () => {
    // jsdom has no adopted stylesheets; the app's web engines do.
    Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, value: [] });
    const { backend } = store({}, { b1: [{ id: "f1", text: "of the first" }] });
    const sample = sampleBackend(0);
    const { ai } = await sample.getState();
    await act(async () =>
      render(
        <MemoryCenter backend={backend} bookId="b1" t={t}>
          <TerminalPanel chats={null} backend={sample} bookId="b1" ai={ai} noticeSeen onDismissNotice={() => {}} t={t} />
        </MemoryCenter>,
      ),
    );
    expect((await openMemory()).getByText("of the first")).toBeTruthy();
    delete (document as Partial<Document>).adoptedStyleSheets;
  });

  it("shows the requests of the AI on the library too", async () => {
    const { backend } = store({ pending: [asked("p1")] });
    render(<App backend={{ ...sampleBackend(0), ...backend }} />);
    expect(await screen.findByText("asked p1")).toBeTruthy();
  });
});
