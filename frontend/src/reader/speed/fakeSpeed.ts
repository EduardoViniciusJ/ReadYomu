import { vi } from "vitest";
import type { HighlightPlace } from "../../contracts";
import type { Mark, SpeedSentence, SpeedSource } from "./types";

type Options = Partial<Pick<SpeedSentence, "endsBlock" | "chapter">> & { marks?: Mark[] };

/** A sentence always on screen. Change `marks` to highlight it. */
export function fakeSentence(text: string, { endsBlock = false, chapter = fakeSentence, marks = [] }: Options = {}) {
  const place: HighlightPlace = { segment: 0, offset: 0, anchor: { cfi: `epubcfi(${text})` }, quote: text, prefix: "", suffix: "" };
  return { text, endsBlock, chapter, show: vi.fn(), follow: vi.fn(), isOnScreen: vi.fn(() => true), place: vi.fn(() => place), marks: vi.fn(() => marks) } satisfies SpeedSentence;
}

/** The sentences one after the other, from the first at each opening. */
export function fakeSource(sentences: SpeedSentence[]) {
  const clear = vi.fn();
  const next = vi.fn(async (queue: SpeedSentence[]) => queue.shift() ?? null);
  const open = vi.fn(() => {
    const queue = [...sentences];
    return { next: () => next(queue), clear };
  });
  const hasSelection = vi.fn(() => false);
  return { source: { open, hasSelection } satisfies SpeedSource, open, next, clear, hasSelection };
}
