import { describe, expect, it } from "vitest";
import { tocProgress, withStarts } from "./tocProgress";
import type { BookLocation, TocItem } from "./types";
import { chapterSeconds } from "./useChapterTime";

const HOUR = 3600;

const entry = (label: string, start: number | undefined, subitems?: TocItem[]): TocItem => ({ label, href: label, start, subitems });

/** Every entry by its label: what the table of contents would show for it. */
function shown(toc: TocItem[], progress: number, bookSeconds: number | null = HOUR) {
  const flat = (items: TocItem[]): TocItem[] => items.flatMap((item) => [item, ...flat(item.subitems ?? [])]);
  const found = tocProgress(toc, progress, bookSeconds);
  return Object.fromEntries(flat(toc).map((item) => [item.label, found.get(item)]));
}

const chapters = [entry("one", 0), entry("two", 0.25), entry("three", 0.75)];

describe("the progress of each chapter", () => {
  it("is complete for a chapter left behind, partial for the current one and zero ahead", () => {
    const all = shown(chapters, 0.5);

    expect(all.one).toEqual({ done: 1, secondsLeft: null });
    expect(all.two).toEqual({ done: 0.5, secondsLeft: 900 });
    expect(all.three).toEqual({ done: 0, secondsLeft: 900 });
  });

  it("is complete as soon as the next chapter starts", () => {
    expect(shown(chapters, 0.25).one).toEqual({ done: 1, secondsLeft: null });
    expect(shown(chapters, 0.25).two).toEqual({ done: 0, secondsLeft: 1800 });
  });

  it("ends the last chapter at the end of the book", () => {
    expect(shown(chapters, 0.875).three).toEqual({ done: 0.5, secondsLeft: 450 });
  });

  it("has no time without enough reading to tell", () => {
    const all = shown(chapters, 0.5, null);

    expect(all.two).toEqual({ done: 0.5, secondsLeft: null });
    expect(all.three).toEqual({ done: 0, secondsLeft: null });
  });

  it("says nothing while the progress is not a number", () => {
    expect(shown(chapters, 0.5).two).toBeDefined();
    expect(shown(chapters, Number.NaN)).toEqual({ one: undefined, two: undefined, three: undefined });
  });
});

describe("a chapter with subchapters", () => {
  const nested = [entry("part", 0, [entry("intro", 0.125), entry("body", 0.25)]), entry("next", 0.5)];

  it("adds them up, and each one ends where the next starts", () => {
    const all = shown(nested, 0.375);

    expect(all.part).toEqual({ done: 0.75, secondsLeft: 450 });
    expect(all.intro).toEqual({ done: 1, secondsLeft: null });
    expect(all.body).toEqual({ done: 0.5, secondsLeft: 450 });
    expect(all.next).toEqual({ done: 0, secondsLeft: 1800 });
  });

  it("is told apart from a first subchapter that starts with it", () => {
    const all = shown([entry("part", 0, [entry("first", 0), entry("second", 0.25)]), entry("next", 0.5)], 0.125);

    expect(all.part).toEqual({ done: 0.25, secondsLeft: 1350 });
    expect(all.first).toEqual({ done: 0.5, secondsLeft: 450 });
  });
});

describe("a chapter without a span of its own", () => {
  it("says nothing when it is empty", () => {
    // "back" starts before "empty": nothing lies between them.
    const all = shown([entry("one", 0), entry("empty", 0.5), entry("back", 0.25)], 0.5);

    expect(all.one).toBeDefined();
    expect(all.empty).toBeUndefined();
  });

  it("says nothing for entries that start at the same place", () => {
    // Two chapters in one file of an EPUB: where the first ends is not known.
    const all = shown([entry("one", 0), entry("two", 0.25), entry("three", 0.25), entry("four", 0.75)], 0.5);

    expect(all.one).toEqual({ done: 1, secondsLeft: null });
    expect(all.two).toBeUndefined();
    expect(all.three).toBeUndefined();
    expect(all.four).toEqual({ done: 0, secondsLeft: 900 });
  });

  it("keeps the numbers of a parent whose subchapters share a place", () => {
    const all = shown([entry("part", 0, [entry("a", 0.25), entry("b", 0.25)]), entry("next", 0.5)], 0.25);

    expect(all.part).toEqual({ done: 0.5, secondsLeft: 900 });
    expect(all.a).toBeUndefined();
    expect(all.b).toBeUndefined();
  });

  it("says nothing for an entry without a place, which does not end the one before", () => {
    const all = shown([entry("one", 0), entry("lost", undefined), entry("two", 0.5)], 0.25);

    expect(all.one).toEqual({ done: 0.5, secondsLeft: 900 });
    expect(all.lost).toBeUndefined();
  });
});

describe("the time of the current chapter", () => {
  it("is the one the footer shows", () => {
    const bookSeconds = 12_345;
    const progress = 0.3217;
    const footer = chapterSeconds(bookSeconds, { progress, chapterEnd: 0.75 } as BookLocation);

    expect(shown(chapters, progress, bookSeconds).two?.secondsLeft).toBe(footer);
  });
});

describe("where the entries start", () => {
  it("is added to the entries the view can place, at any level", () => {
    const toc = [{ label: "One", href: "a", page: "1", subitems: [{ label: "Lost", href: "?" }] }];

    expect(withStarts(toc, (href) => (href === "a" ? 0 : undefined))).toStrictEqual([
      { label: "One", href: "a", page: "1", start: 0, subitems: [{ label: "Lost", href: "?", subitems: undefined }] },
    ]);
  });
});
