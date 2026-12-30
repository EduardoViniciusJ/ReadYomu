import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import type { VocabWord } from "../../vocabulary/contracts";
import { useReaderWords } from "./useReaderWords";

afterEach(cleanup);

const t = messages("pt-BR");
const word = (name: string, fields: Partial<VocabWord> = {}) =>
  ({ id: name, word: name, language: "en", translation: "", sentence: "", learned: false, ...fields }) as VocabWord;

let hook: ReturnType<typeof useReaderWords>;

async function show(language: string | null, words: VocabWord[], overrides: Partial<Backend> = {}) {
  const sample = sampleBackend(0);
  let kept = words;
  const backend: Backend = {
    ...sample,
    getBookLanguage: async () => language,
    listWords: async () => kept,
    setWordLearned: async (id, learned) => {
      kept = kept.map((one) => (one.id === id ? { ...one, learned } : one));
      return kept[0] as VocabWord;
    },
    ...overrides,
  };
  const book = { id: "dune" } as BookSummary;
  function Screen() {
    hook = useReaderWords(backend, book, t);
    return hook.card;
  }
  await act(async () => {
    render(<Screen />);
  });
}

describe("useReaderWords", () => {
  const saved = [word("spice"), word("worm", { learned: true }), word("sable", { language: "fr" })];

  it("underlines the words of the language of the book that are not learned", async () => {
    await show("en", saved);
    expect(hook.words).toEqual(["spice"]);
  });

  it("underlines nothing in Japanese or in an unknown language", async () => {
    await show("ja", [word("砂", { language: "ja" })]);
    expect(hook.words).toEqual([]);
    cleanup();
    await show(null, [word("spice", { language: "" })]);
    expect(hook.words).toEqual([]);
  });

  it("shows the card of a word, and learning it takes the underline away", async () => {
    await show("en", saved);
    await act(async () => hook.show("spice", new DOMRect()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.wordLearn })));
    expect(hook.words).toEqual([]);
    expect(screen.queryByRole("button", { name: t.wordLearn })).toBeNull();
  });

  it("underlines the words of a book of unknown language only in that book", async () => {
    await show(null, [word("spice", { language: "", bookId: "dune" }), word("worm", { language: "", bookId: "other" })]);
    expect(hook.words).toEqual(["spice"]);
  });

  it("does not put the keyboard on the button of the card", async () => {
    await show("en", saved);
    await act(async () => hook.show("spice", new DOMRect()));
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: t.wordLearn }));
  });

  it("keeps the card open and says why a word was not marked learned", async () => {
    await show("en", saved, { setWordLearned: async () => Promise.reject({ code: "not_found" }) });
    await act(async () => hook.show("spice", new DOMRect()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.wordLearn })));
    expect(screen.getByRole("alert").textContent).toBeTruthy();
  });
});
