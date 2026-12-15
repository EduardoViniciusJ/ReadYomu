// Offsets in the text of a page, as Rust counts them.

/** The range between two UTF-16 units of the text of `root`; past the end, its end. */
export function rangeAt(root: Node, start: number, end: number): Range {
  const doc = root.ownerDocument as Document;
  const range = doc.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  const texts = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  let before = 0;
  let started = false;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const after = before + (node.nodeValue?.length ?? 0);
    if (!started && start < after) {
      range.setStart(node, start - before);
      started = true;
    }
    if (started && end <= after) {
      range.setEnd(node, end - before);
      return range;
    }
    before = after;
  }
  if (started) range.setEnd(root, root.childNodes.length);
  return range;
}

/** How many UTF-16 units of the text of `root` come before a point in it. */
export function offsetOf(root: Node, node: Node, offset: number): number {
  const range = (root.ownerDocument as Document).createRange();
  range.setStart(root, 0);
  // A point before `root` moves the start along and leaves nothing in between.
  range.setEnd(node, offset);
  return range.startContainer === root ? range.toString().length : 0;
}
