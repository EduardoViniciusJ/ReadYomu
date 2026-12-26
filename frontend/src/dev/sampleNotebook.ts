// Development only, part of sampleBackend.ts: notebooks in memory.
import type { NotebookStore } from "../contracts";

export function sampleNotebook(): NotebookStore {
  const texts = new Map<string, string>();
  return {
    getNotebook: async (bookId) => texts.get(bookId) ?? "",
    setNotebook: async (bookId, body) => void texts.set(bookId, body),
  };
}
