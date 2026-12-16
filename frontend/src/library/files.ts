/** Files the import accepts. Rust checks again: this only spares the good files of a mixed drop. */
export const BOOK_EXTENSIONS = ["epub", "pdf", "txt"];

export function isBookFile(path: string): boolean {
  return BOOK_EXTENSIONS.includes(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
