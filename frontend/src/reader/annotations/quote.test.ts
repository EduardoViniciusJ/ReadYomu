import { describe, expect, it } from "vitest";
import { rangeAt } from "../textMatch";
import { contextOf, findAgain, findQuote, readable, sameText, spanOf } from "./quote";

function page(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

describe("contextOf", () => {
  const around = (text: string, quote: string) => {
    const start = text.indexOf(quote);
    return contextOf(text, { start, end: start + quote.length });
  };

  it("keeps up to 32 units on each side", () => {
    expect(around(`${"a".repeat(40)}X${"b".repeat(40)}`, "X")).toEqual({ prefix: "a".repeat(32), suffix: "b".repeat(32) });
    expect(around("aXb", "X")).toEqual({ prefix: "a", suffix: "b" });
    expect(around("X", "X")).toEqual({ prefix: "", suffix: "" });
  });

  it("leaves out an emoji that does not fit whole", () => {
    const family = "👩‍👩‍👧";
    const { prefix, suffix } = around(`${family}${"a".repeat(30)}X${"b".repeat(31)}😀`, "X");
    expect(prefix).toBe("a".repeat(30));
    expect(suffix).toBe("b".repeat(31));
    expect(around(`${"b".repeat(60)}X${family}${"c".repeat(40)}`, "X").suffix).toBe(`${family}${"c".repeat(32 - family.length)}`);
  });

  it("never parts an accent from its letter", () => {
    const accented = "é";
    expect(around(`X${"b".repeat(31)}${accented}`, "X").suffix).toBe("b".repeat(31));
  });
});

describe("spanOf and readable", () => {
  it("leaves out the spaces around a selection", () => {
    const body = page("<p> um dois </p>");
    expect(spanOf(body, rangeAt(body, 0, 9))).toEqual({ start: 1, end: 8 });
    expect(spanOf(body, rangeAt(body, 0, 1))).toBeNull();
  });

  it("reads paragraphs and breaks as lines, and other white space as one space", () => {
    const body = page("<p>Um <b>dois</b>\n   três.</p><p>Quatro<br>cinco</p>\n<ul><li>seis</li></ul>");
    const range = rangeAt(body, 0, body.textContent?.length ?? 0);
    expect(readable(range)).toBe("Um dois três.\nQuatro\ncinco\nseis");
    expect(sameText(readable(range), range.toString())).toBe(true);
  });

  it("starts and ends in the middle of the text", () => {
    const body = page("<p>coração 👩‍👩‍👧 aberto</p><p>fim</p>");
    const text = body.textContent ?? "";
    expect(readable(rangeAt(body, text.indexOf("ação"), text.indexOf(" aberto") + 4))).toBe("ação 👩‍👩‍👧 abe");
  });
});

describe("findQuote", () => {
  const saved = (text: string, quote: string, nth = 0) => {
    let start = -1;
    for (let count = 0; count <= nth; count++) start = text.indexOf(quote, start + 1);
    const span = { start, end: start + quote.length };
    return { quote, ...contextOf(text, span) };
  };
  const at = (text: string, quote: Parameters<typeof findQuote>[1], near = 0) => {
    const span = findQuote(text, quote, near);
    return span && text.slice(span.start, span.end);
  };

  it("finds the text after it moved, even with other white space", () => {
    const quote = saved("O mar.\nA ilha é pequena. Fim.", "A ilha é pequena");
    expect(at("Novo. O mar.A  ilha\n é pequena. Fim.", quote)).toBe("A  ilha\n é pequena");
  });

  it("chooses the place with the same neighbors", () => {
    const text = "a casa azul. a casa verde. a casa preta.";
    const quote = saved(text, "casa", 1);
    expect(findQuote(`antes ${text}`, quote, 0)?.start).toBe(6 + text.indexOf("casa verde"));
  });

  it("between equal places, chooses the nearest", () => {
    const quote = { quote: "mar", prefix: "o ", suffix: " azul" };
    const text = "o mar azul, o mar azul, o mar azul";
    expect(findQuote(text, quote, 15)?.start).toBe(14);
  });

  it("does not take a short word somewhere else for it", () => {
    expect(at("uma outra casa qualquer", { quote: "casa", prefix: "na velha ", suffix: " da avó" })).toBeNull();
    expect(at("nada disso", { quote: "casa", prefix: "", suffix: "" })).toBeNull();
    expect(at("qualquer", { quote: " ", prefix: "", suffix: "" })).toBeNull();
  });

  it("takes a long text that appears only once, whatever is around it", () => {
    const quote = { quote: "uma frase bem longa e única", prefix: "xyz", suffix: "xyz" };
    expect(at("a uma frase bem longa e única b", quote)).toBe(quote.quote);
    expect(at("a uma frase bem longa e única b, uma frase bem longa e única c", quote)).toBeNull();
  });

  it("gives the range in the page", () => {
    const body = page("<p>Um <i>dois</i> três</p>");
    expect(findAgain(body, { quote: "dois três", prefix: "Um ", suffix: "" }, 0)?.toString()).toBe("dois três");
  });
});
