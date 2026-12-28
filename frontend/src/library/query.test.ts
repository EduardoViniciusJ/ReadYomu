import { describe, expect, it } from "vitest";
import type { BookSummary } from "../contracts";
import { booksToContinue, countByStatus, DEFAULT_QUERY, languageName, languagesOf, type Query, selectBooks } from "./query";

const book = (id: string, fields: Partial<BookSummary> = {}): BookSummary => ({
  id,
  title: id,
  author: null,
  language: null,
  format: "epub",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
  ...fields,
});

const ids = (books: BookSummary[], query: Partial<Query>) =>
  selectBooks(books, { ...DEFAULT_QUERY, ...query }, "pt-BR").map(({ id }) => id);

describe("filters", () => {
  const books = [
    book("a", { title: "Memória do mar", author: "Zélia Prado", status: "reading", language: "pt-BR" }),
    book("b", { title: "The Glass Road", author: "Ivo Lund", language: "en", format: "pdf" }),
    book("c", { title: "Notes", status: "finished", format: "txt" }),
  ];

  it("shows everything by default", () => expect(ids(books, {})).toHaveLength(3));

  it.each<[string, Partial<Query>, string[]]>([
    ["title, without accents or case", { text: "  MEMORIA " }, ["a"]],
    ["author", { text: "lund" }, ["b"]],
    ["status", { status: "finished" }, ["c"]],
    ["language", { language: "en" }, ["b"]],
    ["format", { format: "txt" }, ["c"]],
    ["all the filters together", { text: "a", language: "pt-BR", format: "pdf" }, []],
  ])("by %s", (_, query, expected) => expect(ids(books, query)).toEqual(expected));
});

describe("sort", () => {
  const books = [
    book("z", { title: "Árvore 10", author: "Beto", lastOpenedAt: 5, importedAt: 1, progress: 0.1 }),
    book("y", { title: "Arvore 9", author: null, lastOpenedAt: null, importedAt: 3, progress: 0.9 }),
    book("x", { title: "Zinco", author: "Ágata", lastOpenedAt: 9, importedAt: 2, progress: 0.5 }),
  ];

  it.each<[Query["sort"], string[]]>([
    ["title", ["y", "z", "x"]],
    ["author", ["x", "z", "y"]],
    ["recent", ["x", "z", "y"]],
    ["imported", ["y", "x", "z"]],
    ["progress", ["y", "x", "z"]],
  ])("by %s", (sort, expected) => expect(ids(books, { sort })).toEqual(expected));

  it("breaks ties by title and does not change the original list", () => {
    const tied = [book("2"), book("10"), book("1")];
    expect(ids(tied, { sort: "progress" })).toEqual(["1", "2", "10"]);
    expect(tied.map(({ id }) => id)).toEqual(["2", "10", "1"]);
  });
});

it("counts the books of each status", () => {
  const books = [book("a", { status: "reading" }), book("b"), book("c")];
  expect(countByStatus(books)).toEqual({ all: 3, unread: 2, reading: 1, finished: 0 });
});

it("continues the last 3 opened books, without the finished ones", () => {
  const books = [
    book("oldest", { status: "reading", lastOpenedAt: 1 }),
    book("old", { status: "reading", lastOpenedAt: 3 }),
    book("last", { status: "reading", lastOpenedAt: 5 }),
    book("done", { status: "finished", lastOpenedAt: 9 }),
    book("before", { status: "reading", lastOpenedAt: 4 }),
  ];
  expect(booksToContinue(books).map(({ id }) => id)).toEqual(["last", "before", "old"]);
  expect(booksToContinue([book("a")])).toEqual([]);
});

it("lists each language once", () => {
  const tags = ["pt", "en", "pt", null];
  expect(languagesOf(tags.map((language, i) => book(`${i}`, { language })))).toEqual(["en", "pt"]);
});

it("names a language and survives an invalid tag", () => {
  expect(languageName("en", "pt-BR")).toBe("inglês");
  expect(languageName("not a tag!", "pt-BR")).toBe("not a tag!");
});
