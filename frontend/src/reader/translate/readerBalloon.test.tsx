// The balloon in the reader: the key, the menu, the selected text and the way to the package.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import { chooseTool, closeTools, openTools, toolItem } from "../testTools";
import type { BookViewControls, BookViewProps } from "../types";
import { SETTLED_MS } from "./useTranslationBalloon";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const t = messages("pt-BR");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };

async function open(hover = true, format: BookSummary["format"] = "epub") {
  const controls = { focus: vi.fn(), clearSelection: vi.fn(), place: () => null, savePosition: async () => {}, clearMark: vi.fn() } as unknown as BookViewControls;
  let props: BookViewProps | null = null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const backend: Backend = { ...sampleBackend(0), getBookLanguage: async () => "en" };
  const setHover = vi.spyOn(backend, "setTranslationHover");
  const onPackage = vi.fn();
  render(
    <Reader
      backend={backend}
      book={{ ...book, format }}
      language="pt-BR"
      t={t}
      settings={DEFAULT_READING_SETTINGS}
      onClose={() => {}}
      views={{ epub: View, txt: View, pdf: View }}
      translation={{ translator: "offline", onlineNoticeSeen: false, hover }}
      onPackage={onPackage}
    />,
  );
  const view = () => props as unknown as BookViewProps;
  await act(async () => view().onReady([], controls));
  return {
    view, setHover, onPackage, select: async (text: string) => {
      await act(async () => view().onSelection({ place: null, text, rect: new DOMRect() }));
      await act(async () => new Promise((done) => setTimeout(done, SETTLED_MS + 5)));
    },
  };
}

const balloon = () => screen.queryByRole("dialog", { name: t.translation });

describe("the balloon in the reader", () => {
  it("turns off and on with T and under the tools", async () => {
    const { setHover } = await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "t" }));
    expect(setHover).toHaveBeenLastCalledWith(false);
    await openTools();
    expect(toolItem(t.translateHover).getAttribute("aria-checked")).toBe("true");
    await closeTools();
    cleanup();
    const off = await open(false);
    await chooseTool(t.translateHover);
    expect(off.setHover).toHaveBeenLastCalledWith(true);
  });

  it("translates the selected text, in any format, and leads to the package", async () => {
    for (const format of ["epub", "txt", "pdf"] as const) {
      const { select, onPackage } = await open(false, format);
      await select("The road.");
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.translateName })));
      // The offline one, with no package yet.
      expect(balloon()?.textContent).toContain(t.balloonNeedsPackage);
      fireEvent.click(screen.getByRole("button", { name: t.balloonDownload }));
      expect(onPackage).toHaveBeenCalledOnce();
      cleanup();
    }
  });

  it("translates by itself with the menu open, and each one stays while the other is used", async () => {
    const { select, view } = await open();
    await select("The road.");
    const menu = () => screen.queryByRole("dialog", { name: t.highlightMenu });
    expect(balloon()?.textContent).toContain(t.balloonNeedsPackage);
    expect(menu()).not.toBeNull();
    // There is nothing left for the button to do.
    expect(screen.queryByRole("button", { name: t.translateName })).toBeNull();
    // Radix hears the presses only after a while.
    await act(async () => new Promise((done) => setTimeout(done, 5)));
    for (const part of [balloon()!, menu()!]) {
      await act(async () => void fireEvent.pointerDown(part, { button: 0 }));
      expect(balloon()).not.toBeNull();
      expect(menu()).not.toBeNull();
    }
    await act(async () => view().onSelection(null));
    expect(balloon()).toBeNull();
    expect(menu()).toBeNull();
  });

  it("closes the balloon first with Escape, and then the menu", async () => {
    const { select } = await open();
    await select("The road.");
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(balloon()).toBeNull();
    expect(screen.queryByRole("dialog", { name: t.highlightMenu })).not.toBeNull();
    // The way to have it back.
    expect(screen.queryByRole("button", { name: t.translateName })).not.toBeNull();
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(screen.queryByRole("dialog", { name: t.highlightMenu })).toBeNull();
  });

  it("keeps the menu under the notice of the online translators", async () => {
    const { select } = await open();
    await select("The road.");
    fireEvent.mouseMove(balloon()!);
    await act(async () => new Promise((done) => setTimeout(done, 5)));
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: t.translator }), { target: { value: "google" } }));
    const notice = screen.getByRole("alertdialog");
    await act(async () => void fireEvent.pointerDown(notice, { button: 0 }));
    // The keys of the menu paint: not from here.
    fireEvent.keyDown(notice, { key: "n" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.cancel })));
    expect(balloon()).not.toBeNull();
    expect(screen.queryByRole("dialog", { name: t.highlightMenu })).not.toBeNull();
  });

  it("does not translate what the marker paints", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const { view } = await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "m" }));
    const place = { segment: 0, offset: 0, anchor: { cfi: "x" }, quote: "The road.", prefix: "", suffix: "" };
    await act(async () => view().onSelection({ place, text: "The road.", rect: new DOMRect(), markable: true, unchanged: () => true }));
    await act(async () => new Promise((done) => setTimeout(done, SETTLED_MS + 5)));
    expect(balloon()).toBeNull();
  });

  it("does not look for a text under the mouse while something is over the book", async () => {
    const { view, select } = await open();
    expect(view().textLanguage).toBe("en");
    expect(view().textWatcher?.isOn()).toBe(true);
    await select("The road.");
    expect(view().textWatcher?.isOn()).toBe(false);
  });
});
