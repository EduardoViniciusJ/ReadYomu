// Development only, part of sampleBackend.ts: pretends to import, without Rust.
import type { Backend, BookSummary, ImportProgress } from "../contracts";
import { fileName } from "../library/files";

const STEP_MS = 400;
const CHOSEN = ["Novo livro.epub", "Novo livro.epub", "Protegido.epub", "capa.png"].map((name) => `C:\\Livros\\${name}`);

type SampleImports = Pick<Backend, "chooseFiles" | "importFiles" | "subscribeImports" | "subscribeDrops">;
type Step = Pick<ImportProgress, "status" | "bookId" | "code">;

/** The same name twice is a duplicate, and "Protegido" fails. `add` puts the book in the library. */
export function sampleImports(books: () => BookSummary[], add: (title: string) => string): SampleImports {
  const listeners = new Set<(progress: ImportProgress) => void>();
  let lastTicket = 0;
  const finish = (path: string): Step => {
    const title = fileName(path).replace(/\.\w+$/, "");
    if (title === "Protegido") return { status: "failed", bookId: null, code: "drm_protected" };
    const known = books().find((book) => book.title === title);
    if (known) return { status: "already_there", bookId: known.id, code: null };
    return { status: "imported", bookId: add(title), code: null };
  };
  const queue = (path: string, position: number, pending: number) => {
    const ticket = ++lastTicket;
    const emit = (step: Step) => {
      for (const listener of listeners) listener({ ticket, fileName: fileName(path), pending, ...step });
    };
    emit({ status: "queued", bookId: null, code: null });
    setTimeout(() => emit({ status: "reading", bookId: null, code: null }), position * STEP_MS);
    setTimeout(() => emit(finish(path)), (position + 1) * STEP_MS);
    return ticket;
  };
  return {
    chooseFiles: async () => CHOSEN,
    importFiles: async (paths) => paths.map((path, index) => queue(path, index, paths.length - index - 1)),
    subscribeImports: async (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // A browser never tells the paths of dropped files.
    subscribeDrops: async () => () => {},
  };
}
