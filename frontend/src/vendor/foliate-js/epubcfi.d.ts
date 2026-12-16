// ReadYomu's own types for the parts of epubcfi.js the tests use.

type Part = { index: number; offset?: number };
export interface ParsedCfi extends Array<Part[]> {
  parent?: Part[][];
}
export function parse(cfi: string): ParsedCfi;
export function joinIndir(...cfis: string[]): string;
export function fromRange(range: Range): string;
export function toRange(doc: Document, parts: ParsedCfi): Range;
export const fake: { fromIndex(index: number): string; toIndex(parts: Part[] | undefined): number };
