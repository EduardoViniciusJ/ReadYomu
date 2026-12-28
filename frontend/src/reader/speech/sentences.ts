/** One sentence of a page, as it is said and where it is in the text of the page. */
export interface Sentence {
  /** What is said: one space for every run of blanks. */
  text: string;
  /** Where it starts and ends in the `textContent` of the root, in UTF-16 units. */
  start: number;
  end: number;
  /** The last one of its paragraph. */
  endsBlock: boolean;
  /** Where the unit `index` of `text` is in the `textContent` of the root. */
  offsetAt(index: number): number;
}

/** Longer ones are cut at a space: book text is not trusted. */
export const MAX_SENTENCE_UNITS = 400;

export function sentencesOf(root: Node, language: string | null): Sentence[] {
  const segmenter = segmenterFor(language);
  return blocksOf(root).flatMap((block) =>
    Array.from(segmenter.segment(block.text), ({ segment, index }) => [index, index + segment.length] as const)
      .flatMap(([from, to]) => pieces(block.text, from, to))
      .map(([from, to], at, all) => sentence(block, from, to, at === all.length - 1)),
  );
}

/** The text of one block, as it is said, and where each unit of it is in the root. */
interface Block {
  text: string;
  at: number[];
}

const BLOCKS = new Set("address article aside blockquote body caption dd div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split(" "));
const SILENT = new Set(["script", "style", "template"]);
const BLANK = /\s/;
const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;
const SAYABLE = /[\p{L}\p{N}]/u;

/** Walks the text of the root in order, as `textContent` counts it. */
function blocksOf(root: Node): Block[] {
  const blocks: Block[] = [];
  let block: Block = { text: "", at: [] };
  let offset = 0;
  // A blank or the end of a line still to be said, and where it was.
  let blank: number | null = null;
  let lineEnded = false;
  const close = () => {
    if (block.text) blocks.push(block);
    block = { text: "", at: [] };
    blank = null;
    lineEnded = false;
  };
  const add = (char: string, where: number) => {
    block.text += char;
    block.at.push(where);
  };
  const read = (data: string) => {
    for (let index = 0; index < data.length; index++) {
      const char = data[index] as string;
      if (BLANK.test(char)) blank ??= offset + index;
      // A soft hyphen is only a place where a line may break.
      else if (char !== "\u00AD") {
        // A word cut by a hyphen at the end of a line goes back together.
        if (lineEnded && LOWER.test(char) && block.text.endsWith("-") && LETTER.test(block.text.at(-2) ?? "")) {
          block.text = block.text.slice(0, -1);
          block.at.pop();
        } else if (blank !== null && block.text) add(" ", blank);
        blank = null;
        lineEnded = false;
        add(char, offset + index);
      }
    }
  };
  const walk = (node: Node, silent: boolean) => {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      const data = node.nodeValue ?? "";
      if (!silent) read(data);
      offset += data.length;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const name = (node as Element).localName.toLowerCase();
    if (name === "br") {
      blank ??= offset;
      lineEnded = true;
      return;
    }
    const isBlock = BLOCKS.has(name);
    if (isBlock) close();
    node.childNodes.forEach((child) => walk(child, silent || SILENT.has(name)));
    if (isBlock) close();
  };
  walk(root, false);
  close();
  return blocks;
}

/** `[from, to)` without blanks around, cut into pieces short enough; none when there is nothing to say. */
function pieces(text: string, from: number, to: number): [number, number][] {
  const found: [number, number][] = [];
  let start = from;
  while (start < to) {
    if (text[start] === " ") {
      start++;
      continue;
    }
    let end = Math.min(to, start + MAX_SENTENCE_UNITS);
    if (end < to) {
      const space = text.lastIndexOf(" ", end);
      if (space > start) end = space;
    }
    const piece = text.slice(start, end).trimEnd();
    if (SAYABLE.test(piece)) found.push([start, start + piece.length]);
    start = end;
  }
  return found;
}

function sentence({ text, at }: Block, from: number, to: number, endsBlock: boolean): Sentence {
  return {
    text: text.slice(from, to),
    start: at[from] as number,
    end: (at[to - 1] as number) + 1,
    endsBlock,
    offsetAt: (index) => at[from + Math.min(Math.max(index, 0), to - from - 1)] as number,
  };
}

/** The language of a book comes from its file: a bad tag means the system's rules. */
function segmenterFor(language: string | null): Intl.Segmenter {
  try {
    return new Intl.Segmenter(language ?? undefined, { granularity: "sentence" });
  } catch {
    return new Intl.Segmenter(undefined, { granularity: "sentence" });
  }
}
