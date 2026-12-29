import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookSummary } from "../contracts";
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

async function show(readBookCover: (id: string) => Promise<ArrayBuffer>, books: BookSummary[]) {
  let shown!: ReturnType<typeof render>;
  await act(async () => {
    shown = render(
      <CoversProvider backend={{ readBookCover }}>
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

it("shows a slide whole", async () => {
  const image = picture(await show(png, [book]))!;
  Object.defineProperties(image, { naturalWidth: { value: 1600 }, naturalHeight: { value: 900 } });
  fireEvent.load(image);
  expect(image.hasAttribute("data-wide")).toBe(true);
});
