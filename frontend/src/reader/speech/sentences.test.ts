import { describe, expect, it } from "vitest";
import { MAX_SENTENCE_UNITS, sentenceAt, sentencesIn, sentencesOf } from "./sentences";

function page(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

const said = (html: string, language: string | null = "en") => sentencesOf(page(html), language).map(({ text }) => text);

describe("sentencesOf", () => {
  it("splits a paragraph into its sentences", () => {
    expect(said("<p>The road was long. Who walked it? Nobody!</p>")).toEqual(["The road was long.", "Who walked it?", "Nobody!"]);
  });

  it("never joins two blocks, even with no blank between them", () => {
    expect(said("<h1>Chapter one</h1><p>It began</p><ul><li>salt</li><li>sand</li></ul>")).toEqual(["Chapter one", "It began", "salt", "sand"]);
  });

  it("reads through inline elements", () => {
    expect(said("<p>He <em>really</em> le<b>ft</b>.</p>")).toEqual(["He really left."]);
  });

  it("says one space for every run of blanks", () => {
    expect(said("<p>\n  The\n   road\t ends.  </p>\n")).toEqual(["The road ends."]);
  });

  it("knows where each sentence and each word is in the text of the page", () => {
    const body = page("<p>\n  One  two.</p><p>Three <i>four</i>.</p>");
    const text = body.textContent ?? "";
    const [first, second] = sentencesOf(body, "en");
    expect(text.slice(first!.start, first!.end)).toBe("One  two.");
    expect(text.slice(second!.start, second!.end)).toBe("Three four.");
    expect(text.slice(first!.offsetAt(first!.text.indexOf("two")))).toMatch(/^two\./);
    expect(text.slice(second!.offsetAt(second!.text.indexOf("four")))).toMatch(/^four/);
  });

  it("takes the line breaks of a PDF page as spaces", () => {
    const layer = "<span>The first line</span><br><span>ends here.</span><br><span>Next.</span>";
    expect(said(layer)).toEqual(["The first line ends here.", "Next."]);
  });

  it("joins a word cut at the end of a line, and only then", () => {
    expect(said("<span>For exam-</span><br><span>ple, this.</span>")).toEqual(["For example, this."]);
    expect(said("<span>With Jean-</span><br><span>Paul today.</span>")).toEqual(["With Jean- Paul today."]);
    expect(said("<p>A well-known road.</p>")).toEqual(["A well-known road."]);
    const body = page("<span>exam-</span><br><span>ple.</span>");
    const [word] = sentencesOf(body, "en");
    expect((body.textContent ?? "").slice(word!.offsetAt(4))).toBe("ple.");
  });

  it("leaves out scripts, styles and pieces with nothing to say", () => {
    expect(said("<style>p { color: red }</style><script>let a</script><p>* * *</p><p> </p><p>Text 1.</p>")).toEqual(["Text 1."]);
  });

  it("cuts a sentence that is too long at a space", () => {
    const long = `${"word ".repeat(300)}end.`;
    const pieces = said(`<p>${long}</p>`);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((piece) => piece.length <= MAX_SENTENCE_UNITS)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
  });

  it("knows which sentence ends its paragraph", () => {
    const ends = (html: string) => sentencesOf(page(html), "en").map(({ text, endsBlock }) => [text, endsBlock]);
    expect(ends("<h1>Chapter one</h1><p>It began. It went on.</p><p>Later.</p>")).toEqual([
      ["Chapter one", true],
      ["It began.", false],
      ["It went on.", true],
      ["Later.", true],
    ]);
    // A line break inside a paragraph does not end it.
    expect(ends("<p>One road.<br>Two roads.</p>").map(([, last]) => last)).toEqual([false, true]);
  });

  it("ends the paragraph only at the last piece of a sentence that is too long", () => {
    const last = sentencesOf(page(`<p>${"word ".repeat(300)}end.</p>`), "en").map(({ endsBlock }) => endsBlock);
    expect(last.length).toBeGreaterThan(1);
    expect(last.at(-1)).toBe(true);
    expect(last.slice(0, -1)).not.toContain(true);
  });

  it("cuts even a text with no space at all", () => {
    const pieces = said(`<p>${"a".repeat(1000)}</p>`);
    expect(pieces.map((piece) => piece.length)).toEqual([400, 400, 200]);
  });

  it("does not fail on a language tag the system refuses", () => {
    expect(said("<p>One. Two.</p>", "not a tag!!")).toEqual(["One.", "Two."]);
    expect(said("<p>One. Two.</p>", null)).toEqual(["One.", "Two."]);
  });

  it("does not end a sentence at a title or at the initials of a name", () => {
    expect(said("<p>Mr. Smith left. He was tired.</p>")).toEqual(["Mr. Smith left.", "He was tired."]);
    expect(said("<p>Then J. R. Smith left.</p>")).toEqual(["Then J. R. Smith left."]);
    expect(said("<p>The (Dr. Jones) house. It was old.</p>")).toEqual(["The (Dr. Jones) house.", "It was old."]);
    expect(said("<p>O Sr. Silva saiu. A Dra. Ana ficou.</p>", "pt")).toEqual(["O Sr. Silva saiu.", "A Dra. Ana ficou."]);
  });

  it("ends a sentence at a place's initials and at a letter that names a thing", () => {
    expect(said("<p>He moved to the U.S. The war had ended.</p>")).toEqual(["He moved to the U.S.", "The war had ended."]);
    expect(said("<p>They chose plan B. Nobody objected.</p>")).toEqual(["They chose plan B.", "Nobody objected."]);
    expect(said("<p>He read J.R.R. Tolkien. She wrote to J. Smith.</p>")).toEqual(["He read J.R.R. Tolkien.", "She wrote to J. Smith."]);
  });

  it("does not slow down with a book made of initials", () => {
    const started = performance.now();
    expect(said(`<p>${"A. ".repeat(60_000)}</p>`).length).toBeGreaterThan(100);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it("does not end a sentence between an abbreviation and its number", () => {
    expect(said("<p>See Fig. 5. It is red.</p>")).toEqual(["See Fig. 5.", "It is red."]);
    expect(said("<p>No. He left.</p>")).toEqual(["No.", "He left."]);
  });

  it("still ends a sentence at a word that only looks like an abbreviation", () => {
    expect(said("<p>So did I. She left.</p>")).toEqual(["So did I.", "She left."]);
    expect(said("<p>He saw the alms. Then he left.</p>")).toEqual(["He saw the alms.", "Then he left."]);
  });
});

describe("sentenceAt", () => {
  const at = (html: string, word: string, language: string | null = "en") => {
    const body = page(html);
    const texts = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let node = texts.nextNode();
    while (node && !node.nodeValue?.includes(word)) node = texts.nextNode();
    const found = node && sentenceAt(node, node.nodeValue?.indexOf(word) ?? 0, language);
    return found && { text: found.sentence.text, from: found.sentence.text.slice(found.index), root: found.root.nodeName };
  };

  it("finds the sentence of a place and the place in it, reading only its block", () => {
    const html = "<p>Not this.</p><p>One  road. Two <i>long</i>  roads.</p><p>Nor this.</p>";
    expect(at(html, "road.")).toEqual({ text: "One road.", from: "road.", root: "P" });
    expect(at(html, "long")).toEqual({ text: "Two long roads.", from: "long roads.", root: "P" });
    expect(at(html, "roads")).toEqual({ text: "Two long roads.", from: "roads.", root: "P" });
  });

  it("finds it in a word cut at the end of a line", () => {
    expect(at("<div><span>For exam-</span><br><span>ple, this.</span></div>", "ple")).toMatchObject({ text: "For example, this.", from: "ple, this." });
  });

  it("finds none where nothing can be said", () => {
    expect(at("<p>* * *</p>", "*")).toBeNull();
  });
});

describe("sentencesIn", () => {
  it("cuts a plain text", () => {
    expect(sentencesIn("Mr. Smith\n left. He  ran", "en")).toEqual(["Mr. Smith left.", "He ran"]);
    expect(sentencesIn(" \n", "en")).toEqual([]);
  });

  it("puts words back together as in a page", () => {
    expect(sentencesIn("One exam-\nple of a light\u00ADhouse.", "en")).toEqual(["One example of a lighthouse."]);
    expect(sentencesIn("The pre- and post-war years.", "en")).toEqual(["The pre- and post-war years."]);
  });
});
