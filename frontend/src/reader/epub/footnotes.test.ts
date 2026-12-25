import { describe, expect, it } from "vitest";
import type { FoliateBook } from "../../vendor/foliate-js/view.js";
import { footnoteOf } from "./footnotes";

const NS = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"';
const parse = (body: string) => new DOMParser().parseFromString(`<html ${NS}><head><title>x</title></head><body>${body}</body></html>`, "application/xhtml+xml");

/** A chapter and a file of notes, as foliate gives them. */
function bookOf(chapter: string, notes: string) {
  const files = ["one.xhtml", "notes.xhtml"];
  const book: FoliateBook = {
    sections: [chapter, notes].map((body) => ({ createDocument: () => parse(body) })),
    resolveHref: (href) => {
      const [file = "", id = ""] = href.split("#");
      return { index: files.indexOf(file), anchor: (doc) => doc.getElementById(id) };
    },
  };
  /** The note of the first link of the chapter, or of the file of notes. */
  return (from: "chapter" | "notes" = "chapter") => {
    const link = parse(from === "chapter" ? chapter : notes).querySelector("a[href]") as Element;
    return footnoteOf(link, link.getAttribute("href") ?? "", book);
  };
}
const text = (note: Awaited<ReturnType<typeof footnoteOf>>) => note?.paragraphs.map((runs) => runs.map((run) => run.text).join(""));

describe("footnoteOf", () => {
  it("reads a note the publisher marked, wherever its sign is", async () => {
    const chapter = '<p><a epub:type="noteref" href="notes.xhtml#n1">see note</a> begins.</p>';
    const open = bookOf(chapter, '<aside epub:type="footnote" id="n1"><p>First <em>line</em>.</p><p><strong>Second</strong> line.</p></aside>');
    const note = await open();
    expect(note?.mark).toBe("see note");
    expect(text(note)).toEqual(["First line.", "Second line."]);
    expect(note?.paragraphs[0]).toContainEqual({ text: "line", italic: true, bold: false });
    expect(note?.paragraphs[1]).toContainEqual({ text: "Second", italic: false, bold: true });
  });

  it("knows an unmarked one by its short sign in the middle of the text, and leaves the sign and the way back out", async () => {
    const chapter = '<p>The sea<sup><a id="r1" href="notes.xhtml#n1">1</a></sup> rose.</p>';
    const notes = '<p><a id="n1" href="one.xhtml#r1">1</a>. A long story. <a href="one.xhtml#r1">↩</a></p>';
    const open = bookOf(chapter, notes);
    expect(await open()).toEqual({ mark: "1", paragraphs: [[{ text: "A long story.", italic: false, bold: false }]] });
    // From the note, the same sign leads back to the text: a plain jump.
    expect(await open("notes")).toBeNull();
  });

  it("leaves the other links alone", async () => {
    const note = '<p id="n1">Text.</p>';
    for (const link of ['See <a href="notes.xhtml#n1">chapter two</a>', 'See <a href="notes.xhtml">1</a>', '<a href="notes.xhtml#n1">1</a> opens the line', 'Gone<a href="notes.xhtml#nothing">1</a>', 'Out<a href="other.xhtml#n1">1</a>'])
      expect(await bookOf(`<p>${link}</p>`, note)(), link).toBeNull();
    const chapter = `<div id="n1">${"<p>A whole chapter.</p>".repeat(300)}</div>`;
    expect(await bookOf('<p>Long<a href="notes.xhtml#n1">1</a></p>', chapter)()).toBeNull();
    expect(await bookOf('<p>Empty<a href="notes.xhtml#n1">1</a></p>', '<p id="n1"> </p>')()).toBeNull();
  });

  it("gives only text, whatever the note has inside", async () => {
    const hostile = '<p id="n1">Safe <img src="x" onerror="alert(1)"/><script>alert(2)</script><style>p{}</style>&lt;b&gt;tag&lt;/b&gt; <a href="javascript:alert(3)">link</a></p>';
    const note = await bookOf('<p>Bad<a href="notes.xhtml#n1">*</a></p>', hostile)();
    expect(text(note)).toEqual(["Safe <b>tag</b> link"]);
    for (const run of note?.paragraphs.flat() ?? []) expect(Object.keys(run).sort()).toEqual(["bold", "italic", "text"]);
  });
});
