import { describe, expect, it } from "vitest";
import type { Bookmark, BookNote } from "../../contracts";
import { clusterMarks, type Mark, markSources } from "./marks";
import { highlight } from "./testHighlight";

const note = (id: string, change: Partial<BookNote> = {}): BookNote => ({
  id,
  segment: 2,
  offset: 30,
  anchor: { cfi: `epubcfi(${id})` },
  body: id,
  source: "user",
  chapter: null,
  page: null,
  createdAt: 0,
  updatedAt: 0,
  ...change,
});

const bookmark: Bookmark = { id: "mark", segment: 4, offset: 0, cfi: "epubcfi(mark)", quote: "", label: null, createdAt: 0 };

const yellow = highlight("yellow", { segment: 1, offset: 5 });
const green = highlight("green", { segment: 3, offset: 7, color: "green" });
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe("markSources", () => {
  it("marks highlights, notes and bookmarks, each with its place", () => {
    expect(markSources([yellow], [note("note")], [bookmark], null)).toEqual([
      { id: "yellow", kind: "highlight", color: "yellow", place: { segment: 1, offset: 5, cfi: "epubcfi(yellow)" } },
      { id: "note", kind: "note", place: { segment: 2, offset: 30, cfi: "epubcfi(note)" } },
      { id: "mark", kind: "bookmark", place: { segment: 4, offset: 0, cfi: "epubcfi(mark)" } },
    ]);
  });

  it("gives the places of a PDF an empty CFI", () => {
    const onPage = highlight("pdf", { segment: 8, offset: 250, anchor: { parts: [] } });
    const beside = note("beside", { segment: 8, offset: 500, anchor: { page: 8, y: 0.5 } });
    expect(markSources([onPage], [beside], [], null).map(({ place }) => place.cfi)).toEqual(["", ""]);
  });

  it("keeps how far across the page a bookmark is", () => {
    expect(markSources([], [], [{ ...bookmark, cfi: "", x: 750 }], null)[0]?.place).toEqual({ segment: 4, offset: 0, cfi: "", x: 750 });
  });

  it("filters only the highlights by color", () => {
    expect(ids(markSources([yellow, green], [note("note")], [bookmark], "green"))).toEqual(["green", "note", "mark"]);
  });

  it("leaves out lost highlights and notes of the whole book", () => {
    const lost = highlight("lost", { orphan: true });
    const whole = note("whole", { segment: null, offset: null, anchor: null });
    expect(ids(markSources([lost, yellow], [whole, note("note")], [], null))).toEqual(["yellow", "note"]);
  });
});

describe("clusterMarks", () => {
  const mark = (id: string, progress: number): Mark => ({ id, kind: "highlight", color: "yellow", progress, place: { segment: 0, offset: 0, cfi: "" } });
  const groups = (marks: Mark[], gap: number) => clusterMarks(marks, gap).map(({ progress, marks: inside }) => [progress, ids(inside)]);

  it("keeps apart the ones that can be told apart, in the order of the bar", () => {
    expect(groups([mark("late", 0.8), mark("early", 0.2)], 0.01)).toEqual([
      [0.2, ["early"]],
      [0.8, ["late"]],
    ]);
  });

  it("joins close ones at the place of the first", () => {
    expect(groups([mark("b", 0.505), mark("a", 0.5)], 0.01)).toEqual([[0.5, ["a", "b"]]]);
  });

  it("does not chain: far from the first starts another", () => {
    expect(groups([mark("a", 0.5), mark("b", 0.508), mark("c", 0.516)], 0.01)).toEqual([
      [0.5, ["a", "b"]],
      [0.516, ["c"]],
    ]);
  });
});
