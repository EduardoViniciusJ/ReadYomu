import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { sampleOcr } from "../dev/sampleOcr";
import { messages } from "../i18n";
import type { OcrStatus } from "./contracts";
import { BookOcr } from "./OcrNotice";
import { OcrPanel } from "./OcrPanel";

afterEach(cleanup);
const t = messages("en");
const STATUS: OcrStatus = { bookId: "b1", state: "unread", done: 0, total: 24, failed: 0, language: null, standIn: null, code: null };

function fake(status: Partial<OcrStatus>, more: Partial<Backend> = {}) {
  let emit = (_: OcrStatus) => {};
  const next = { ...STATUS, ...status };
  const backend: Backend = {
    ...sampleBackend(0),
    ...sampleOcr([next]),
    subscribeOcr: async (listener) => {
      emit = listener;
      return () => {};
    },
    startOcr: vi.fn(async () => ({ ...next, state: "queued" as const })),
    cancelOcr: vi.fn(async () => ({ ...next, state: "stopped" as const })),
    setBookLanguage: vi.fn(async (_id: string, tag: string | null) => tag),
    openOcrSettings: vi.fn(async () => {}),
    ...more,
  };
  return { backend, emit: (event: Partial<OcrStatus>) => act(async () => emit({ ...next, ...event })) };
}

async function show(status: Partial<OcrStatus>, more: Partial<Backend> = {}) {
  const onRead = vi.fn();
  const onAsking = vi.fn();
  const made = fake(status, more);
  await act(async () => void render(<BookOcr backend={made.backend} bookId="b1" language="en" t={t} onRead={onRead} onAsking={onAsking} />));
  return { ...made, onRead, onAsking };
}

const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const text = () => screen.queryByRole("status")?.textContent ?? null;

describe("the notice of the scanned pages", () => {
  it("says nothing of a book without them, nor of one whose pages were all read", async () => {
    await show({ state: "none", total: 0 });
    expect(text()).toBeNull();
    cleanup();
    await show({ state: "finished", done: 24 });
    expect(text()).toBeNull();
  });

  it("offers to read them, and follows the pages until the end", async () => {
    const { backend, emit, onRead } = await show({});
    expect(text()).toBe(t.ocrUnread.replace("{n}", "24"));
    await press(t.ocrStart);
    expect(backend.startOcr).toHaveBeenCalledWith("b1", null);
    expect(text()).toBe(t.ocrQueued);
    await emit({ state: "reading", done: 7 });
    expect(text()).toBe(`${t.ocrReading} 7 ${t.pageOf} 24`);
    expect((screen.getByRole("progressbar") as HTMLProgressElement).value).toBe(7);
    await emit({ state: "finished", done: 24 });
    expect(text()).toBeNull();
    expect(onRead).toHaveBeenCalled();
  });

  it("asks for the language of the book with the first pages, and at any end", async () => {
    const { emit, onRead } = await show({});
    await emit({ state: "reading", done: 0 });
    expect(onRead).not.toHaveBeenCalled();
    for (const done of [1, 2, 3]) await emit({ state: "reading", done });
    expect(onRead).toHaveBeenCalledTimes(3);
    // Each time reads the whole book: not at every page.
    for (const done of [4, 5, 6]) await emit({ state: "reading", done });
    expect(onRead).toHaveBeenCalledTimes(3);
    for (const [times, state] of [[4, "stopped"], [5, "failed"], [6, "finished"]] as const) {
      await emit({ state, done: 6 });
      expect(onRead).toHaveBeenCalledTimes(times);
      await emit({ state: "reading", done: 6 });
    }
  });

  it("does not go back to an answer older than what it heard", async () => {
    let answer = (_: OcrStatus) => {};
    const { emit } = await show({}, { startOcr: () => new Promise((resolve) => (answer = resolve)) });
    await press(t.ocrStart);
    await emit({ state: "failed", code: "ocr_unavailable" });
    await act(async () => answer({ ...STATUS, state: "reading" }));
    expect(text()).toBe(t.errorOcrUnavailable);
  });

  it("does not follow the reading of another book", async () => {
    const { emit } = await show({});
    await emit({ bookId: "b2", state: "reading", done: 3 });
    expect(text()).toBe(t.ocrUnread.replace("{n}", "24"));
  });

  it("cancels, and goes on later", async () => {
    const { backend } = await show({ state: "reading", done: 7 });
    await press(t.cancel);
    expect(backend.cancelOcr).toHaveBeenCalledWith("b1");
    expect(text()).toContain(t.ocrStopped);
    await press(t.ocrGoOn);
    expect(backend.startOcr).toHaveBeenCalledWith("b1", null);
  });

  it("without the language, opens the settings or reads with another one", async () => {
    const { backend } = await show({ state: "language_missing", language: "fr", standIn: "en-US" });
    expect(text()).toContain("French");
    await press(t.ocrOpenSettings);
    expect(backend.openOcrSettings).toHaveBeenCalledOnce();
    await press(t.ocrStandIn.replace("{language}", "American English"));
    expect(backend.startOcr).toHaveBeenCalledWith("b1", "en-US");
  });

  it("asks the language nobody could tell", async () => {
    const { backend, onRead } = await show({ state: "language_missing" });
    expect(text()).toBe(t.ocrLanguageUnknown);
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: t.bookLanguage }), { target: { value: "pt" } }));
    expect(backend.setBookLanguage).toHaveBeenCalledWith("b1", "pt");
    expect(backend.startOcr).toHaveBeenCalledWith("b1", null);
    expect(onRead).toHaveBeenCalledOnce();
  });

  it("says how many pages failed and why a reading or a button did", async () => {
    await show({ state: "finished", done: 22, failed: 2 });
    expect(text()).toBe(t.ocrSomeFailed.replace("{n}", "2"));
    cleanup();
    await show({ state: "failed", code: "ocr_unavailable" }, { startOcr: () => Promise.reject({ code: "book_file_missing" }) });
    expect(text()).toBe(t.errorOcrUnavailable);
    await press(t.ocrAgain);
    expect(screen.getByRole("alert").textContent).toBe(t.errorBookFileMissing);
  });

  it("tells the reader while it waits for an answer, so that the bar stays", async () => {
    const { emit, onAsking } = await show({});
    expect(onAsking).toHaveBeenLastCalledWith(true);
    await emit({ state: "reading", done: 1 });
    expect(onAsking).toHaveBeenLastCalledWith(false);
    await emit({ state: "language_missing" });
    expect(onAsking).toHaveBeenLastCalledWith(true);
    await press(t.close);
    expect(onAsking).toHaveBeenLastCalledWith(false);
  });

  it("goes away when closed, and comes back with something new", async () => {
    const { emit } = await show({});
    await press(t.close);
    expect(text()).toBeNull();
    await emit({ state: "failed", code: "pdf_engine_missing" });
    expect(text()).toBe(t.errorPdfEngineMissing);
  });
});

describe("the books being read, in the library", () => {
  const books = [{ id: "b1", title: "Atlas" }, { id: "b2", title: "Contos" }] as BookSummary[];

  it("shows each one with its title, until it is read", async () => {
    const { backend, emit } = fake({});
    await act(async () => void render(<OcrPanel backend={backend} books={books} selectedId={null} language="en" t={t} />));
    expect(screen.queryByRole("region")).toBeNull();
    await emit({ state: "reading", done: 7 });
    await emit({ bookId: "b2", state: "queued" });
    // A book that was removed.
    await emit({ bookId: "gone", state: "queued" });
    expect(screen.getAllByRole("status").map((one) => one.textContent)).toEqual([`Atlas: ${t.ocrReading} 7 ${t.pageOf} 24`, `Contos: ${t.ocrQueued}`]);
    await emit({ state: "finished", done: 24 });
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("shows what was going on before it opened, unless it heard something newer", async () => {
    let answer = (_: OcrStatus[]) => {};
    const { backend, emit } = fake({}, { listOcr: () => new Promise((resolve) => (answer = resolve)) });
    await act(async () => void render(<OcrPanel backend={backend} books={books} selectedId={null} language="en" t={t} />));
    await emit({ state: "reading", done: 7 });
    await act(async () => answer([{ ...STATUS, state: "queued" }, { ...STATUS, bookId: "b2", state: "language_missing" }]));
    expect(screen.getAllByRole("status").map((one) => one.textContent)).toEqual([`Atlas: ${t.ocrReading} 7 ${t.pageOf} 24`, `Contos: ${t.ocrLanguageUnknown}`]);
  });

  it("leaves to the details the book they are about", async () => {
    const { backend, emit } = fake({});
    await act(async () => void render(<OcrPanel backend={backend} books={books} selectedId="b1" language="en" t={t} />));
    await emit({ state: "reading", done: 7 });
    expect(screen.queryByRole("region")).toBeNull();
  });
});
