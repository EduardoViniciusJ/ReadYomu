import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { BookSummary } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { Reader } from "./Reader";

afterEach(() => {
  cleanup();
  window.innerWidth = 1024;
});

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

const View = () => <div />;

async function show(windowWidth: number) {
  window.innerWidth = windowWidth;
  await act(async () => {
    render(
      <Reader
        backend={sampleBackend(0)}
        book={book}
        language="pt-BR"
        t={messages("pt-BR")}
        settings={DEFAULT_READING_SETTINGS}
        onClose={() => {}}
        views={{ epub: View, pdf: View, txt: View }}
      />,
    );
  });
}

const open = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** The row under the top bar: the book, and the board beside it. */
const room = () => screen.getByRole("main").parentElement!.style.paddingRight;
const panelUnderBar = () => document.getElementById("reader-panel")!.parentElement!.className.includes("top-14");

describe("the reader in a narrow window", () => {
  it.each([
    ["Painel lateral", "280px"],
    ["Ajustes de leitura", "360px"],
  ])("puts %s below the top bar and keeps its place beside the book", async (name, width) => {
    await show(600);
    expect(room()).toBe("");
    await open(name);
    expect(panelUnderBar()).toBe(true);
    expect(room()).toBe(width);
    await open(name);
    expect(room()).toBe("");
  });

  it("changes nothing in a wide window", async () => {
    await show(1280);
    await open("Painel lateral");
    expect(panelUnderBar()).toBe(false);
    expect(room()).toBe("");
  });
});
