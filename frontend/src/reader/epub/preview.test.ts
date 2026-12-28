import { describe, expect, it } from "vitest";
import type { FoliateBook } from "../../vendor/foliate-js/view.js";
import { PREVIEW_CHARS, previewOf } from "./preview";

const NS = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:xlink="http://www.w3.org/1999/xlink"';
const parse = (body: string) => new DOMParser().parseFromString(`<html ${NS}><head><title>x</title></head><body>${body}</body></html>`, "application/xhtml+xml");

/** What the link shows, in a book of two files as foliate gives them. */
function preview(target: string, link = '<a href="text/two.xhtml#here">section 2.1</a>') {
  const files = ["text/one.xhtml", "text/two.xhtml"];
  const book: FoliateBook = {
    sections: [`<p>As told in ${link}, the sea rose.</p>`, target].map((body) => ({
      createDocument: () => parse(body),
      resolveHref: (href: string) => (/^\w+:/.test(href) ? href : new URL(href, "book:/text/").pathname.slice(1)),
    })),
    resolveHref: (href) => {
      const [file = "", id] = href.split("#");
      const index = files.indexOf(file);
      return index < 0 ? null : { index, anchor: (doc) => (id ? doc.getElementById(id) : 0) };
    },
  };
  const element = parse(`<p>As told in ${link}, the sea rose.</p>`).querySelector("a[href]") as Element;
  return previewOf(element, element.getAttribute("href") ?? "", book);
}
type Shown = Awaited<ReturnType<typeof preview>>;
const text = (shown: Shown) => shown?.paragraphs.map((runs) => runs.map((run) => run.text).join(""));

describe("previewOf", () => {
  it("shows a note as the balloon of notes does", async () => {
    const note = '<aside epub:type="footnote" id="here"><p>First <em>line</em>.</p></aside>';
    const shown = await preview(note, '<a epub:type="noteref" href="text/two.xhtml#here">1</a>');
    expect(text(shown)).toEqual(["First line."]);
    expect(shown?.paragraphs[0]).toContainEqual({ text: "line", italic: true, bold: false });
    expect(shown?.image).toBeNull();
  });

  it("shows the image and the caption of a figure, wherever its mark is", async () => {
    const image = '<img src="../images/map.png" alt="A map"/>';
    const figures = [
      `<figure id="here">${image}<figcaption>Figure 3. The coast.</figcaption></figure>`,
      `<figure>${image.replace("<img", '<img id="here"')}<figcaption>Figure 3. The coast.</figcaption></figure>`,
      `<figure>${image}<figcaption id="here">Figure 3. The coast.</figcaption></figure>`,
      `<figure>${image}<figcaption><a id="here"/>Figure 3. The coast.</figcaption></figure>`,
      `<div id="here">${image}<p>Figure 3. The coast.</p></div>`,
    ];
    for (const figure of figures) {
      const shown = await preview(`<p>Before.</p>${figure}<p>After.</p>`);
      expect(shown?.image, figure).toBe("images/map.png");
      expect(text(shown), figure).toEqual(["Figure 3. The coast."]);
    }
  });

  it("takes an empty mark for what comes right after it", async () => {
    const figure = '<figure><img src="../images/map.png"/><figcaption>Figure 3.</figcaption></figure>';
    for (const mark of ['<a id="here"/>', '<p><a id="here"/></p>\n', '<div id="here"/>']) {
      const shown = await preview(`<p>Before.</p>${mark}${figure}<p>After.</p>`);
      expect(shown?.image, mark).toBe("images/map.png");
      expect(text(shown), mark).toEqual(["Figure 3."]);
    }
  });

  it("does not take a chapter laid out in a table for a table", async () => {
    const chapter = `<table><tr><td>${"<p>An old book.</p>".repeat(100)}<h2 id="here">2.1 Tides</h2><p>Rises.</p></td></tr></table>`;
    expect(text(await preview(chapter))).toEqual(["2.1 Tides", "Rises."]);
  });

  it("finds the image inside a drawing, and shows a figure without words", async () => {
    const drawing = '<figure id="here"><svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="../images/map.png"/></svg></figure>';
    expect(await preview(drawing)).toEqual({ paragraphs: [], image: "images/map.png" });
  });

  it("shows the title and the start of a section, up to the next one", async () => {
    const body = "<p>The tide <em>rises</em>.</p><p>It falls.</p>";
    const next = "<h2>2.2 Winds</h2><p>Another matter.</p>";
    const sections = [
      `<h2 id="here">2.1 Tides</h2>${body}${next}`,
      `<h2><a id="here"/>2.1 Tides</h2>${body}${next}`,
      `<a id="here"/><h2>2.1 Tides</h2>${body}${next}`,
      `<section id="here"><h2>2.1 Tides</h2>${body}</section><section>${next}</section>`,
    ];
    for (const section of sections) {
      const shown = await preview(`<p>Before.</p>${section}`);
      expect(text(shown), section).toEqual(["2.1 Tides", "The tide rises.", "It falls."]);
      expect(shown?.paragraphs[0], section).toEqual([{ text: "2.1 Tides", italic: false, bold: true }]);
      expect(shown?.paragraphs[1], section).toContainEqual({ text: "rises", italic: true, bold: false });
    }
  });

  it("goes on through the smaller sections inside it", async () => {
    const shown = await preview('<h2 id="here">2 Sea</h2><p>Intro.</p><h3>2.1 Tides</h3><p>Rises.</p><h2>3 Land</h2>');
    expect(text(shown)).toEqual(["2 Sea", "Intro.", "2.1 Tides", "Rises."]);
  });

  it("starts at the paragraph the link points to", async () => {
    const shown = await preview('<p>Before.</p><p>The <span id="here">storm</span> came.</p><p>Then calm.</p>');
    expect(text(shown)).toEqual(["The storm came.", "Then calm."]);
  });

  it("starts at the top of a file when the link names no place in it", async () => {
    const shown = await preview("<h1>Two</h1><p>It begins.</p>", '<a href="text/two.xhtml">chapter two</a>');
    expect(text(shown)).toEqual(["Two", "It begins."]);
  });

  it("cuts a long text and says so", async () => {
    const shown = await preview(`<h2 id="here">Long</h2>${"<p>Word after word after word.</p>".repeat(200)}`);
    const all = text(shown)?.join("") ?? "";
    expect(all.length).toBeGreaterThan(PREVIEW_CHARS / 2);
    expect(all.length).toBeLessThanOrEqual(PREVIEW_CHARS + 1);
    expect(all.endsWith("…")).toBe(true);
  });

  it("writes a table one row per line", async () => {
    const table = '<table id="here"><caption>Table 1</caption><tr><th>Year</th><th>Tide</th></tr><tr><td>1890</td><td>3 m</td></tr></table>';
    expect(text(await preview(`${table}<p>After.</p>`))).toEqual(["Table 1", "Year · Tide", "1890 · 3 m"]);
  });

  it("shows nothing for a link that is broken or leads to nothing", async () => {
    expect(await preview("<p>Text.</p>")).toBeNull();
    expect(await preview('<p id="here">Text.</p>', '<a href="text/gone.xhtml#here">gone</a>')).toBeNull();
    expect(await preview('<p id="here"> </p>')).toBeNull();
  });

  it("gives only text, whatever is there", async () => {
    const hostile = '<div id="here"><p onclick="alert(1)">Safe <script>alert(2)</script><style>p{}</style>&lt;b&gt;tag&lt;/b&gt; <a href="javascript:alert(3)">link</a></p><iframe src="https://tracker.invalid/"/></div>';
    const shown = await preview(hostile);
    expect(text(shown)).toEqual(["Safe <b>tag</b> link"]);
    for (const run of shown?.paragraphs.flat() ?? []) expect(Object.keys(run).sort()).toEqual(["bold", "italic", "text"]);
  });

  it("never gives an image from outside the book", async () => {
    for (const src of ["https://tracker.invalid/a.png", " HTTPS://tracker.invalid/a.png", "//tracker.invalid/a.png", "data:image/svg+xml,x", "javascript:alert(1)", "file:///c:/a.png"]) {
      const shown = await preview(`<figure id="here"><img src="${src}"/><figcaption>Figure 3.</figcaption></figure>`);
      expect(shown, src).toEqual({ paragraphs: [[{ text: "Figure 3.", italic: false, bold: false }]], image: null });
    }
  });
});
