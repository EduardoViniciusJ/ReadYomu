import { describe, expect, it } from "vitest";
import { textAt } from "./textAt";

/** The text under the first letter of `on`, or `skip` letters after it. */
function under(html: string, on: string, language: string | null = "en", { skip = 0, paragraph = false } = {}) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const letterAt = () => {
    const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const offset = node.nodeValue?.indexOf(on) ?? -1;
      if (offset >= 0) return { node, offset: offset + skip };
    }
    return null;
  };
  const found = textAt(doc, { x: 0, y: 0 }, { language, paragraph, letterAt });
  return found && { sentences: found.sentences, word: found.word, marked: found.range.toString() };
}

describe("textAt", () => {
  it("finds the word and its sentence", () => {
    expect(under("<p>One road. The <i>salt</i> road ended. Later.</p>", "salt", "en", { skip: 2 })).toEqual({
      sentences: ["The salt road ended."],
      word: "salt",
      marked: "The salt road ended.",
    });
  });

  it("keeps a word whole through an apostrophe, inline tags and the end of a line", () => {
    expect(under("<p>He didn't go.</p>", "n't")?.word).toBe("didn't");
    expect(under("<p>He didn’t go.</p>", "didn")?.word).toBe("didn’t");
    expect(under("<p>It is un<b>believ</b>able.</p>", "able")?.word).toBe("unbelievable");
    const cut = "<div><span>For exam-</span><br><span>ple, this.</span></div>";
    expect(under(cut, "ple")).toEqual({ sentences: ["For example, this."], word: "example", marked: "For exam-ple, this." });
    expect(under(cut, "exam")?.word).toBe("example");
  });

  it("finds the sentence on a period or a number, with no word", () => {
    expect(under("<p>It ended in 1999.</p>", "1999")).toMatchObject({ sentences: ["It ended in 1999."], word: null });
    expect(under("<p>It ended.</p>", ".")).toMatchObject({ sentences: ["It ended."], word: null });
  });

  it("finds nothing in a blank or out of the text", () => {
    expect(under("<p>The road.</p>", " road")).toBeNull();
    expect(under('<p>The road.</p><img src="x.png">', "nowhere")).toBeNull();
    expect(under("<p>* * *</p>", "*")).toBeNull();
  });

  it("finds a word of Chinese and Japanese, which have no blanks between them", () => {
    expect(under("<p>道は長い。誰も来ない。</p>", "道", "ja")).toEqual({ sentences: ["道は長い。"], word: "道", marked: "道は長い。" });
    expect(under("<p>わたしは学生です。</p>", "学", "ja")?.word).toBe("学生");
    expect(under("<p>我们喜欢读书。</p>", "欢", "zh")?.word).toBe("喜欢");
    expect(under("<p>我们喜欢读书。</p>", "欢", null)?.word).toBe("喜欢");
  });

  it("gives only the sentence where the system cannot tell the words apart", () => {
    expect(under("<p>ถนนสายนี้ยาว</p>", "ถ", "th")).toMatchObject({ word: null });
  });

  it("finds the whole paragraph, a sentence at a time", () => {
    const html = "<p>Before.</p><p>One <i>road</i>. Two roads.</p><p>After.</p>";
    expect(under(html, "road", "en", { paragraph: true })).toEqual({ sentences: ["One road.", "Two roads."], word: null, marked: "One road. Two roads." });
  });
});
