import { afterEach, describe, expect, it } from "vitest";
import { sentenceOf } from "./sentenceOf";

afterEach(() => {
  document.body.innerHTML = "";
});

function page(html: string): HTMLElement {
  document.body.innerHTML = `<div id="page">${html}</div>`;
  return document.getElementById("page") as HTMLElement;
}

/** The range of `word` in the text node that has it, `skip` matches later. */
function rangeOf(root: Node, word: string, skip = 0): Range {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = skip;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const data = node.nodeValue ?? "";
    for (let at = data.indexOf(word); at >= 0; at = data.indexOf(word, at + 1)) {
      if (left-- > 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + word.length);
      return range;
    }
  }
  throw new Error(`no ${word}`);
}

describe("sentenceOf", () => {
  it("gives the sentence around the selected word", () => {
    const root = page("<p>The sand is dry. The spice must flow. Nobody argues.</p>");
    expect(sentenceOf(rangeOf(root, "spice"), root, "en")).toBe("The spice must flow.");
  });

  it("goes over inline elements and stops at the paragraph", () => {
    const root = page("<h1>Arrakis</h1><p>A <em>desert</em>\n planet with <b>spice</b></p><p>Another one.</p>");
    expect(sentenceOf(rangeOf(root, "spice"), root, "en")).toBe("A desert planet with spice");
  });

  it("finds the one selected among equal words", () => {
    const root = page("<p>Spice is life. They sell spice.</p>");
    expect(sentenceOf(rangeOf(root, "spice"), root, "en")).toBe("They sell spice.");
  });

  it("joins the lines of a PDF page, also a word cut by a hyphen", () => {
    const root = page("<span>The harvest of the mé-</span><br><span>lange goes on. More.</span>");
    expect(sentenceOf(rangeOf(root, "harvest"), root, null)).toBe("The harvest of the mélange goes on.");
  });

  it("gives nothing for a selection outside the page", () => {
    const root = page("<p>Inside.</p>");
    document.body.append("outside words");
    expect(sentenceOf(rangeOf(document.body, "outside"), root, "en")).toBe("");
  });
});
