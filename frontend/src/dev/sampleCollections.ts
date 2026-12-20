// Development only, part of sampleBackend.ts: collections in memory, without Rust.
import type { BookSummary, Collection, Collections } from "../contracts";

export function sampleCollections(books: () => BookSummary[]): Collections {
  let all: Collection[] = [];
  const save = (id: string, name: string, bookIds: string[]) => {
    if (all.some((other) => other.id !== id && other.name === name)) throw { code: "collection_name_taken" };
    const saved = { id, name, bookIds };
    all = [...all.filter((other) => other.id !== id), saved].sort((a, b) => a.name.localeCompare(b.name));
    return saved;
  };
  const find = (id: string) => {
    const found = all.find((collection) => collection.id === id);
    if (!found) throw { code: "collection_not_found" };
    return found;
  };
  return {
    listCollections: async () => {
      const ids = new Set(books().map(({ id }) => id));
      return all.map((collection) => ({ ...collection, bookIds: collection.bookIds.filter((id) => ids.has(id)) }));
    },
    createCollection: async (name) => save(crypto.randomUUID(), name, []),
    renameCollection: async (id, name) => void save(id, name, find(id).bookIds),
    deleteCollection: async (id) => {
      const gone = find(id);
      all = all.filter((collection) => collection !== gone);
    },
    setBookInCollection: async (id, bookId, included) => {
      const { name, bookIds } = find(id);
      const others = bookIds.filter((other) => other !== bookId);
      save(id, name, included ? [...others, bookId] : others);
    },
  };
}
