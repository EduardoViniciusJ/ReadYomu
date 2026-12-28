import { describe, expect, it } from "vitest";
import { MAX_SENTENCE_UNITS, sentencesOf } from "./sentences";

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
});
