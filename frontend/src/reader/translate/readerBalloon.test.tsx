// The balloon in the reader: the key, the menu, the selected text and the way to the package.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import { chooseTool, closeTools, openTools, toolItem } from "../testTools";
import type { BookViewControls, BookViewProps } from "../types";

afterEach(cleanup);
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
  return { view, setHover, onPackage, select: (text: string) => act(async () => view().onSelection({ place: null, text, rect: new DOMRect() })) };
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

  it("does not look for a text under the mouse while something is over the book", async () => {
    const { view, select } = await open();
    expect(view().textLanguage).toBe("en");
    expect(view().textWatcher?.isOn()).toBe(true);
    await select("The road.");
    expect(view().textWatcher?.isOn()).toBe(false);
  });
});
