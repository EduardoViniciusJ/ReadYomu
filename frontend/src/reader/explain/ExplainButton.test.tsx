import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAgent, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import type { BookSelection, BookViewControls, BookViewProps } from "../types";

vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const t = messages("pt-BR");
const NAME = "Explicar com IA";
const book: BookSummary = {
  id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading",
  progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: null,
};
const place = { segment: 0, offset: 3, quote: "salt", anchor: { cfi: "x" } } as unknown as BookSelection["place"];
const selection = (at: BookSelection["place"]) =>
  ({ text: "salt", rect: new DOMRect(10, 10, 20, 10), place: at, end: { segment: 0, offset: 7 }, whyNot: at ? null : "fixedLayoutNoHighlight" }) as unknown as BookSelection;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, value: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (document as Partial<Document>).adoptedStyleSheets;
});

/** The book reports its selection; without a place given, none. */
let report: (at: BookSelection["place"] | undefined) => void;

async function select(at: BookSelection["place"], last: AiAgent | null) {
  const clearSelection = vi.fn();
  const View = ({ onReady, onSelection }: BookViewProps) => {
    report = (at) => onSelection(at === undefined ? null : selection(at));
    return (
    <button type="button" onClick={() => (onReady([], { clearSelection, focus() {}, savePosition: async () => {} } as unknown as BookViewControls), onSelection(selection(at)))}>
      select
    </button>
    );
  };
  const backend = sampleBackend(0);
  const command = vi.spyOn(backend, "aiAgentCommand");
  vi.spyOn(backend, "setReaderSelection");
  const ai = { last, paths: { claude: null, codex: null, opencode: null } };
  render(
    <Reader backend={backend} book={book} language="pt-BR" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}}
      views={{ epub: View, txt: View, pdf: View }} terminalNoticeSeen ai={ai} />,
  );
  await act(async () => fireEvent.click(screen.getByText("select")));
  const sent = vi.mocked(backend.setReaderSelection).mock;
  return { command, clearSelection, selections: () => sent.calls.map(([, selected]) => selected) };
}
const explain = () => act(async () => fireEvent.click(screen.getByRole("button", { name: NAME })));
const aiTab = () => screen.getByRole("tab", { name: "IA" }).getAttribute("aria-selected");

describe("the button of the selection", () => {
  it("opens the AI tab with a new chat that asks, and keeps the selection for the AI", async () => {
    const { command, clearSelection } = await select(place, "codex");
    expect(command).not.toHaveBeenCalled();
    await explain();
    expect(command.mock.calls).toEqual([["b1", "codex", "start", undefined, "explain_selection"]]);
    expect(aiTab()).toBe("true");
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
    expect(clearSelection).not.toHaveBeenCalled();
  });

  it("keeps the selection when the panel changes the width of the book, and its menu stays closed", async () => {
    vi.useFakeTimers();
    try {
      const { selections } = await select(place, "codex");
      await explain();
      // The book is laid out again: it reports the same text, then nothing.
      await act(async () => report(place));
      expect(screen.queryByRole("button", { name: NAME })).toBeNull();
      await act(async () => report(undefined));
      await act(async () => vi.advanceTimersByTime(1000));
      expect(selections()).toEqual([expect.objectContaining({ place })]);
      // The user selects the same text again.
      await act(async () => report(place));
      expect(screen.getByRole("button", { name: NAME })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // A press in a PDF tells nothing until it is released, with the new selection.
  it("opens the menu again when the user selects the same text, and not when the panel is touched", async () => {
    await select(place, "codex");
    await explain();
    fireEvent.pointerDown(screen.getByRole("tab", { name: "IA" }));
    await act(async () => report(place));
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
    fireEvent.pointerDown(screen.getByText("select"));
    await act(async () => report(place));
    expect(screen.getByRole("button", { name: NAME })).toBeTruthy();
  });

  it("without a program used before, shows the list and what to do", async () => {
    const { command } = await select(place, null);
    await explain();
    expect(command).not.toHaveBeenCalled();
    expect(aiTab()).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe(t.askNoProgram);
  });

  it("is not there when the place of the selection is unknown: the AI could not read it", async () => {
    await select(null, "codex");
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
  });
});
