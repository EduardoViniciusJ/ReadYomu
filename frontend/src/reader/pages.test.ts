import { describe, expect, it } from "vitest";
import { estimatedPages, pageNumber, publisherPages } from "./pages";

describe("pageNumber", () => {
  it("only takes a whole number of a page of the book", () => {
    expect(["1", " 30 ", "0", "31", "-2", "2.5", "1e1", "x", ""].map((typed) => pageNumber(typed, 30))).toEqual([
      1, 30, null, null, null, null, null, null, null,
    ]);
  });
});

describe("the publisher's pages", () => {
  const pages = publisherPages([
    { label: " xii ", href: "a.xhtml#xii" },
    { label: "1", href: "b.xhtml#p1", subitems: [{ label: "2", href: "b.xhtml#p2" }] },
    { label: "", href: "b.xhtml#blank" },
    { label: "5", href: "c.xhtml#p5" },
  ]);

  it("finds roman numbers and nested pages, and knows the gaps", () => {
    expect(pages?.find("XII")).toEqual({ page: "xii", target: "a.xhtml#xii" });
    expect(pages?.find("2")).toEqual({ page: "2", target: "b.xhtml#p2" });
    expect(pages?.find("3")).toBeNull();
    expect(pages?.find("")).toBeNull();
    expect(pages).toMatchObject({ last: "5", approximate: false });
  });

  it("is on the page foliate says, or on none before the first", () => {
    expect(pages?.at({ segment: 0, offset: 0 }, { label: " xii ", href: "a.xhtml#xii" })).toBe("xii");
    expect(pages?.at({ segment: 0, offset: 0 }, null)).toBeNull();
  });

  it("does not exist in a book without marks", () => {
    for (const list of [null, undefined, [], [{ label: " ", href: "a" }]]) expect(publisherPages(list)).toBeNull();
  });
});

describe("the estimated pages", () => {
  const pages = estimatedPages([1000, 0, 4000, 700]);

  it("counts 1500 characters a page through the chapters", () => {
    expect(pages).toMatchObject({ last: "4", approximate: true });
    expect(pages?.at({ segment: 0, offset: 999 })).toBe("1");
    expect(pages?.at({ segment: 2, offset: 499 })).toBe("1");
    expect(pages?.at({ segment: 2, offset: 500 })).toBe("2");
    expect(pages?.at({ segment: 3, offset: 9999 })).toBe("4");
  });

  it("finds the start of each page, and it is in that page", () => {
    expect(pages?.find("2")).toEqual({ page: "2", target: { segment: 2, offset: 500 } });
    for (const page of ["1", "2", "3", "4"]) {
      const target = pages?.find(page)?.target;
      expect(typeof target === "object" && pages?.at(target)).toBe(page);
    }
    expect(pages?.find("5")).toBeNull();
  });

  it("does not exist in a book without text", () => {
    expect(estimatedPages([0, 0])).toBeNull();
  });
});
