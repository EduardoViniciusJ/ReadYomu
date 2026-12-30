import { sentencesOf } from "../speech/sentences";

/** The sentence of `root` where the range starts; empty when it is not in it. */
export function sentenceOf(range: Range, root: Node, language: string | null): string {
  if (!root.contains(range.startContainer)) return "";
  const before = range.startContainer.ownerDocument?.createRange();
  if (!before) return "";
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const offset = before.toString().length;
  return sentencesOf(root, language).find(({ end }) => offset < end)?.text ?? "";
}
