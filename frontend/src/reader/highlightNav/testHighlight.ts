import type { Highlight } from "../../contracts";

/** A highlight for the tests: only its place, color and state matter here. */
export function highlight(id: string, change: Partial<Highlight> = {}): Highlight {
  return {
    id,
    segment: 0,
    offset: 0,
    anchor: { cfi: `epubcfi(${id})` },
    quote: id,
    prefix: "",
    suffix: "",
    color: "yellow",
    note: null,
    orphan: false,
    source: "user",
    chapter: null,
    page: null,
    createdAt: 0,
    updatedAt: 0,
    ...change,
  };
}
