import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookSummary, OpeningParagraph } from "../contracts";
import { BookCover } from "./BookCover";
import { CoversProvider } from "./covers";

const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
let made = 0;

beforeEach(() => {
  made = 0;
  URL.createObjectURL = () => `blob:${++made}`;
  URL.revokeObjectURL = () => {};
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

const book: BookSummary = {
  id: "a",
  title: "Farol",
  author: null,
  language: null,
  format: "pdf",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: 3,
  hasCover: true,
};
const png = () => Promise.resolve(Uint8Array.of(0x89, 0x50, 0x4e, 0x47).buffer);

const nothing = () => Promise.resolve<OpeningParagraph[]>([]);

async function show(
  readBookCover: (id: string) => Promise<ArrayBuffer>,
  books: BookSummary[],
  readBookOpening: (id: string) => Promise<OpeningParagraph[]> = nothing,
) {
  let shown!: ReturnType<typeof render>;
  await act(async () => {
    shown = render(
      <CoversProvider backend={{ readBookCover, readBookOpening }}>
        {books.map((each, index) => (
          <BookCover key={index} book={each} />
        ))}
      </CoversProvider>,
    );
  });
  return shown.container;
}

const picture = (from: HTMLElement) => from.querySelector("img");
const drawing = (from: HTMLElement) => from.querySelector("svg");

it("shows the cover of the file, not a drawn one", async () => {
  const shown = await show(png, [book]);
  expect(picture(shown)?.getAttribute("src")).toBe("blob:1");
  expect(drawing(shown)).toBeNull();
});

it("reads the cover once for the same book in two places", async () => {
  const read = vi.fn(png);
  const shown = await show(read, [book, book]);
  expect(shown.querySelectorAll("img")).toHaveLength(2);
  expect(read).toHaveBeenCalledTimes(1);
});

it("draws one for a book without a cover, and does not ask for it", async () => {
  const read = vi.fn(png);
  const shown = await show(read, [{ ...book, hasCover: false }]);
  expect(drawing(shown)).not.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("draws one when the cover cannot be read", async () => {
  const shown = await show(() => Promise.reject({ code: "book_cover_missing" }), [book]);
  expect(drawing(shown)).not.toBeNull();
  expect(picture(shown)).toBeNull();
});

it("shows no drawn cover while the real one is read", async () => {
  const shown = await show(() => new Promise(() => {}), [book]);
  expect(drawing(shown)).toBeNull();
});

/** Loads the cover with this size; whether it lies whole on the card instead of filling it. */
async function liesOnTheCard(naturalWidth: number, naturalHeight: number) {
  const image = picture(await show(png, [book]))!;
  Object.defineProperties(image, { naturalWidth: { value: naturalWidth }, naturalHeight: { value: naturalHeight } });
  fireEvent.load(image);
  cleanup();
  return image.hasAttribute("data-wide");
}

it("shows a slide or a square cover whole, and fills the card with an upright one", async () => {
  expect(await liesOnTheCard(1600, 900)).toBe(true);
  expect(await liesOnTheCard(800, 800)).toBe(true);
  // A4, letter and a common cover.
  expect(await liesOnTheCard(595, 842)).toBe(false);
  expect(await liesOnTheCard(612, 792)).toBe(false);
  expect(await liesOnTheCard(600, 900)).toBe(false);
});

const txt: BookSummary = { ...book, format: "txt", hasCover: false };
const page = () => Promise.resolve<OpeningParagraph[]>([
  { heading: true, text: "Capítulo I" },
  { heading: false, text: "<b>Era</b> uma vez." },
]);
const sheet = (from: HTMLElement) => from.querySelector(".cover-sheet");

it.each(["txt", "epub"] as const)("shows the first page of a %s without a cover", async (format) => {
  const shown = await show(png, [{ ...txt, format }], page);
  expect([...(sheet(shown)?.children ?? [])].map((each) => each.textContent)).toEqual(["Capítulo I", "<b>Era</b> uma vez."]);
  expect(sheet(shown)?.querySelectorAll("[data-heading]")).toHaveLength(1);
  // What the book wrote is only text.
  expect(shown.querySelector("b")).toBeNull();
  expect(drawing(shown)).toBeNull();
});

it("keeps the cover an EPUB brought, and does not ask for its text", async () => {
  const read = vi.fn(page);
  const shown = await show(png, [{ ...book, format: "epub" }], read);
  expect(picture(shown)).not.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("shows the first page when the cover of an EPUB is lost", async () => {
  const shown = await show(() => Promise.reject({ code: "book_cover_missing" }), [{ ...book, format: "epub" }], page);
  expect(sheet(shown)).not.toBeNull();
});

it("reads the first page once for the same book in two places", async () => {
  const read = vi.fn(page);
  const shown = await show(png, [txt, txt], read);
  expect(shown.querySelectorAll(".cover-sheet")).toHaveLength(2);
  expect(read).toHaveBeenCalledTimes(1);
});

it("draws a cover for a book with no text, or one that cannot be read", async () => {
  expect(drawing(await show(png, [txt], nothing))).not.toBeNull();
  cleanup();
  expect(drawing(await show(png, [txt], () => Promise.reject({ code: "book_file_missing" })))).not.toBeNull();
});

it("shows no drawn cover while the first page is read", async () => {
  const shown = await show(png, [txt], () => new Promise(() => {}));
  expect(drawing(shown)).toBeNull();
});

it("never asks a PDF for its text", async () => {
  const read = vi.fn(page);
  expect(drawing(await show(png, [{ ...book, hasCover: false }], read))).not.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("gives every card the same shape, whatever the file", () => {
  const css = readFileSync("src/components.css", "utf8");
  const shapes = [...css.matchAll(/([^{}]*)\{([^{}]*aspect-ratio:[^{}]*)\}/g)].filter(([, selector = ""]) => selector.includes(".cover"));
  expect(shapes).toHaveLength(1);
  expect(shapes[0]?.[2]).toContain("aspect-ratio: 2 / 3;");
});

it("centers a title page, but not a page of text", async () => {
  expect(sheet(await show(png, [txt], page))?.hasAttribute("data-title-page")).toBe(true);
  cleanup();
  const long = () => Promise.resolve([{ heading: false, text: "Era uma vez. ".repeat(50) }]);
  expect(sheet(await show(png, [txt], long))?.hasAttribute("data-title-page")).toBe(false);
});
