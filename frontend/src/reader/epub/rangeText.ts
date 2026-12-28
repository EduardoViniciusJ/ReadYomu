/** Each starts and ends a line. The page may be a copy without styles, so the names tell. */
const BLOCKS = new Set(
  "address article aside blockquote br dd div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tr ul".split(" "),
);
/** Side by side on the page. */
const CELLS = new Set(["td", "th"]);
/** Not text for the reader. */
const UNREAD = new Set(["script", "style", "title"]);

/** The text of a part of a page, a paragraph a line, whatever the line breaks in its file. */
export function textOfRange(range: Range): string {
  const lines = [""];
  const read = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      lines.push((lines.pop() ?? "") + (node.nodeValue ?? ""));
      return;
    }
    const name = node.nodeName.toLowerCase();
    if (UNREAD.has(name)) return;
    if (BLOCKS.has(name)) lines.push("");
    if (CELLS.has(name)) lines.push(`${lines.pop() ?? ""} `);
    node.childNodes.forEach(read);
    if (BLOCKS.has(name)) lines.push("");
  };
  read(range.cloneContents());
  return lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
