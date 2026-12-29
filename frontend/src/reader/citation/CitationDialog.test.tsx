import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookCitation, Citation, CitationDraft } from "../../contracts";
import { sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { CitationDialog } from "./CitationDialog";
import type { CitedPassage } from "./passage";

const t = messages("pt-BR");
const filled: BookCitation = {
  authors: [{ family: "Assis", given: "Machado de" }], title: "Dom Casmurro", subtitle: "",
  edition: null, place: "", publisher: "Garnier", year: 1899, firstSheet: null,
};
const draft: CitationDraft = { citation: filled, saved: true, locator: { kind: "pages", first: "3", last: null }, sheet: false };
const passage: CitedPassage = { quote: "Uma frase", from: { segment: 2, offset: 0 }, to: null, printed: null, sheets: [3, 3] };
const styled = (text: string) => ({ html: `<p><b>${text}</b></p>`, text });
const made = (text: string): Citation => ({ quotation: styled(`quote ${text}`), reference: styled(`ref ${text}`) });

let copied: string[];

beforeEach(() => {
  copied = [];
  localStorage.clear();
  // jsdom has <dialog>, but not showModal().
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  vi.stubGlobal("ClipboardItem", undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(over: Partial<CitationDraft> = {}, backend: Partial<Backend> = {}, cited: CitedPassage = passage) {
  const full: Backend = {
    ...sampleBackend(0),
    formatCitation: async (_, { citation, style, locator }) => made(`${style} ${citation.year} ${locator.kind === "pages" ? locator.first : ""}`),
    saveCitation: vi.fn(async () => {}),
    ...backend,
  };
  const onClose = vi.fn();
  await act(async () => {
    render(<CitationDialog backend={full} bookId="b1" isPdf passage={cited} draft={{ ...draft, ...over }} onClose={onClose} t={t} />);
  });
  return { backend: full, onClose };
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => act(async () => void fireEvent.change(field(name), { target: { value } }));
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const form = () => document.querySelector("form") as HTMLFormElement;
const preview = () => field(t.citeQuotationPreview).value;

describe("the window of a citation", () => {
  it("shows both texts and copies each with its own button", async () => {
    await open();
    expect(preview()).toBe("quote abnt 1899 3");
    await press(t.citeCopy);
    await press(t.citeCopyReference);
    expect(copied).toEqual(["quote abnt 1899 3", "ref abnt 1899 3"]);
    expect(screen.getByText(t.citeCopied)).toBeTruthy();
  });

  it("remembers the style chosen", async () => {
    await open();
    await type(t.citeStyle, "apa");
    expect(preview()).toBe("quote apa 1899 3");
    cleanup();
    await open();
    expect(preview()).toBe("quote apa 1899 3");
  });

  it("keeps what is typed about the book, and nothing when nothing is typed", async () => {
    const { backend } = await open();
    expect(backend.saveCitation).not.toHaveBeenCalled();
    await type(t.citePublisher, "Outra");
    expect(backend.saveCitation).toHaveBeenLastCalledWith("b1", { ...filled, publisher: "Outra" });
    expect(form().dataset.unsaved).toBe("false");
  });

  it("says it is unsaved while a save is on its way or has failed", async () => {
    await open({}, { saveCitation: () => Promise.reject({ code: "database_error" }) });
    await type(t.citePublisher, "Outra");
    expect(form().dataset.unsaved).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe(t.errorDatabase);
  });

  it("shows only the answer of the last request", async () => {
    const answers: ((citation: Citation) => void)[] = [];
    await open({}, { formatCitation: () => new Promise((answer) => answers.push(answer)) });
    await type(t.citeYear, "1900");
    await act(async () => answers[1]?.(made("new")));
    await act(async () => answers[0]?.(made("old")));
    expect(preview()).toBe("quote new");
  });

  it("does not copy a preview that no longer matches the fields", async () => {
    const answers: ((citation: Citation) => void)[] = [];
    await open({}, { formatCitation: () => new Promise((answer) => answers.push(answer)) });
    await act(async () => answers[0]?.(made("old")));
    await type(t.citeYear, "1900");
    expect((screen.getByRole("button", { name: t.citeCopy }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps a correction made by hand when a field changes, and copies it as plain text", async () => {
    await open();
    await type(t.citeQuotationPreview, "corrigido");
    await type(t.citeYear, "1900");
    expect(preview()).toBe("corrigido");
    expect(screen.getByText(t.citeStale)).toBeTruthy();
    expect(form().dataset.unsaved).toBe("true");
    await press(t.citeCopy);
    expect(copied).toEqual(["corrigido"]);
    await press(t.citeRedo);
    expect(preview()).toBe("quote abnt 1900 3");
  });

  it("asks before closing over a correction", async () => {
    const { onClose } = await open();
    await type(t.citeReferencePreview, "outra");
    await press(t.citeClose);
    expect(onClose).not.toHaveBeenCalled();
    await press(t.citeKeep);
    await press(t.citeClose);
    await press(t.citeDiscardConfirm);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says clearly that the number of the page is the sheet of the file", async () => {
    await open({ sheet: true });
    expect(screen.getByRole("note").textContent).toBe(t.citeSheetNotice);
    await type(t.citePage, "xiv");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("numbers the passage from the sheet the user names as page 1", async () => {
    await open({ sheet: true });
    await type(t.citeFirstSheet, "2");
    expect(field(t.citePage).value).toBe("2");
    expect(screen.queryByRole("note")).toBeNull();
    await type(t.citeFirstSheet, "");
    expect(field(t.citePage).value).toBe("3");
    expect(screen.getByRole("note")).toBeTruthy();
  });

  it("forgets a sheet saved before as soon as the field changes", async () => {
    // Rust numbered the page with the saved sheet: 3 is page 1.
    await open({ citation: { ...filled, firstSheet: 3 }, locator: { kind: "pages", first: "1", last: null } });
    await type(t.citeFirstSheet, "");
    expect(field(t.citePage).value).toBe("3");
    expect(screen.getByRole("note").textContent).toBe(t.citeSheetNotice);
  });

  it("goes back to what the PDF prints when the sheet does not number the passage", async () => {
    const printed = { ...passage, printed: { first: "xiv", last: "xiv" } };
    await open({ citation: { ...filled, firstSheet: 3 }, locator: { kind: "pages", first: "1", last: null } }, {}, printed);
    await type(t.citeFirstSheet, "9");
    expect(field(t.citePage).value).toBe("xiv");
    expect(field(t.citePageLast).value).toBe("");
    expect(screen.queryByRole("note")).toBeNull();
  });

  const escape = () => act(async () => void fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true })));

  it("takes Esc over the question as going back: only the button discards", async () => {
    const { onClose } = await open();
    await type(t.citeQuotationPreview, "corrigido");
    await escape();
    expect(screen.getByText(t.citeDiscard)).toBeTruthy();
    await escape();
    expect(screen.queryByText(t.citeDiscard)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(preview()).toBe("corrigido");
  });

  it("opens again, with the correction, when the browser closes it by itself", async () => {
    const { onClose } = await open();
    await type(t.citeQuotationPreview, "corrigido");
    const dialog = screen.getByRole("dialog");
    dialog.removeAttribute("open");
    await act(async () => void fireEvent(dialog, new Event("close")));
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(preview()).toBe("corrigido");
    expect(screen.getByText(t.citeDiscard)).toBeTruthy();
  });

  it("brings the focus back when the button that had it goes away", async () => {
    await open();
    await press(t.citeAddAuthor);
    const remove = screen.getByRole("button", { name: `${t.citeRemoveAuthor} 2` });
    remove.focus();
    await act(async () => void fireEvent.click(remove));
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("keeps the keys from the book behind it, wherever the focus is", async () => {
    const reader = vi.fn();
    window.addEventListener("keydown", reader);
    const { onClose } = await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "n" }));
    expect(reader).not.toHaveBeenCalled();
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", reader);
  });

  it("asks for what is missing", async () => {
    await open({ citation: { ...filled, authors: [] } }, { formatCitation: () => Promise.reject({ code: "incomplete_citation" }) });
    expect(screen.getByText(t.citeIncomplete)).toBeTruthy();
    expect((screen.getByRole("button", { name: t.citeCopy }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("leaves a number half typed as not known", async () => {
    const { backend } = await open();
    await type(t.citeYear, "18");
    expect(backend.saveCitation).toHaveBeenLastCalledWith("b1", { ...filled, year: null });
  });
});
