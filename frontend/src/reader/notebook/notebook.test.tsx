import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";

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

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(change: Partial<Backend> = {}) {
  const backend: Backend = {
    ...sampleBackend(0),
    getNotebook: vi.fn(async () => "saved before"),
    setNotebook: vi.fn(async () => {}),
    ...change,
  };
  const View = () => <div />;
  const view = render(
    <StrictMode>
      <Reader
        backend={backend}
        book={book}
        language="pt-BR"
        t={messages("pt-BR")}
        settings={DEFAULT_READING_SETTINGS}
        onClose={() => {}}
        views={{ epub: View, txt: View, pdf: View }}
      />
    </StrictMode>,
  );
  await pass(0);
  fireEvent.click(screen.getByRole("button", { name: "Painel lateral" }));
  fireEvent.click(screen.getByRole("tab", { name: "Caderno" }));
  return { backend, ...view };
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Caderno" });
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

describe("notebook", () => {
  it("shows the saved text of the book", async () => {
    const { backend } = await open();
    expect(field().value).toBe("saved before");
    expect(backend.getNotebook).toHaveBeenCalledWith("b1");
  });

  it("saves once, half a second after the typing stops", async () => {
    const { backend } = await open();
    type("a");
    await pass(400);
    type("ab");
    await pass(499);
    expect(backend.setNotebook).not.toHaveBeenCalled();
    await pass(1);
    expect(backend.setNotebook).toHaveBeenCalledExactlyOnceWith("b1", "ab");
  });

  it("saves at once when the field loses the focus", async () => {
    const { backend } = await open();
    type("left");
    fireEvent.blur(field());
    expect(backend.setNotebook).toHaveBeenCalledExactlyOnceWith("b1", "left");
  });

  it("saves what is pending when the book closes", async () => {
    const { backend, unmount } = await open();
    type("closing");
    unmount();
    expect(backend.setNotebook).toHaveBeenCalledExactlyOnceWith("b1", "closing");
  });

  it("keeps the text when the tab changes", async () => {
    await open();
    type("kept");
    fireEvent.click(screen.getByRole("tab", { name: "Sumário" }));
    fireEvent.click(screen.getByRole("tab", { name: "Caderno" }));
    expect(field().value).toBe("kept");
  });

  it("stays locked when the text could not be read, so it is not replaced", async () => {
    const getNotebook = () => Promise.reject({ code: "database_error" });
    const { backend, unmount } = await open({ getNotebook });
    expect(field().disabled).toBe(true);
    expect(screen.getByRole("alert")).toBeTruthy();
    unmount();
    expect(backend.setNotebook).not.toHaveBeenCalled();
  });

  it("says a save failed, keeps the text and tries it again", async () => {
    const setNotebook = vi.fn(async () => {}).mockRejectedValueOnce({ code: "database_error" });
    await open({ setNotebook });
    type("important");
    await pass(500);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(field().value).toBe("important");
    fireEvent.blur(field());
    expect(setNotebook).toHaveBeenCalledTimes(2);
    expect(setNotebook).toHaveBeenLastCalledWith("b1", "important");
  });

  it("goes to all the notes", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Todas as notas" }));
    expect(screen.getByRole("tabpanel", { name: /^Destaques e notas/ })).toBeTruthy();
  });
});
