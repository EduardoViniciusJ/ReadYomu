import { describe, expect, it } from "vitest";
import { cleanCss, cleanMarkup } from "./clean";

const XHTML = "application/xhtml+xml";
const xhtml = (head: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head>${head}</head><body>${body}</body></html>`;

/** Every style sheet becomes `blob:css-N`, and the test keeps its text. */
function clean(markup: string, type = XHTML) {
  const sheets: string[] = [];
  const out = cleanMarkup(markup, type, (css) => {
    sheets.push(css);
    return `blob:css-${sheets.length}`;
  });
  const parsed = new DOMParser().parseFromString(out, type as DOMParserSupportedType);
  return { out, doc: parsed, sheets };
}

const tags = (doc: Document) => Array.from(doc.querySelectorAll("body *"), (el) => el.localName);
const one = (doc: Document, selector: string) => {
  const el = doc.querySelector(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};

describe("cleanMarkup", () => {
  it("empties scripts without removing them, so positions do not move", () => {
    const { doc } = clean(xhtml(`<script src="evil.js"/>`, `<script>parent.hacked = 1</script><p>Text</p><script type="module">x()</script>`));
    expect(tags(doc)).toEqual(["script", "p", "script"]);
    for (const script of doc.querySelectorAll("script")) {
      expect(script.textContent).toBe("");
      expect(script.attributes.length).toBe(0);
    }
  });

  it("empties scripts inside SVG too", () => {
    const { doc } = clean(xhtml("", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`));
    expect(one(doc, "svg script").textContent).toBe("");
  });

  it("removes every event handler attribute", () => {
    const { out } = clean(
      xhtml("", `<p onclick="a()">x</p><img src="a.png" onerror="b()"/><svg xmlns="http://www.w3.org/2000/svg" onload="c()"><rect onmouseover="d()"/></svg>`),
    );
    expect(out).not.toMatch(/\son\w+=/i);
    expect(out).toContain('src="a.png"');
  });

  it("removes javascript: and other dangerous links, even disguised", () => {
    const { doc } = clean(
      xhtml(
        "",
        `<a id="a" href="javascript:alert(1)">1</a><a id="b" href=" JaVa&#x09;Script:alert(1)">2</a><a id="c" href="vbscript:x">3</a><a id="d" href="data:text/html,x">4</a>`,
      ),
    );
    for (const id of ["a", "b", "c", "d"]) expect(one(doc, `#${id}`).hasAttribute("href")).toBe(false);
  });

  it("stops SVG animations from rewriting a link", () => {
    const { doc } = clean(
      xhtml("", `<svg xmlns="http://www.w3.org/2000/svg"><a href="#x"><set attributeName="href" to="javascript:alert(1)"/><text>t</text></a></svg>`),
    );
    expect(one(doc, "set").hasAttribute("attributeName")).toBe(false);
    expect(one(doc, "set").hasAttribute("to")).toBe(false);
  });

  it("keeps links inside the book and web links, which the app handles on click", () => {
    const { doc } = clean(
      xhtml("", `<a id="a" href="two.xhtml#x">1</a><a id="b" href="#n1">2</a><a id="c" href="https://example.org">3</a><a id="d" href="mailto:a@example.org">4</a>`),
    );
    expect(one(doc, "#a").getAttribute("href")).toBe("two.xhtml#x");
    expect(one(doc, "#b").getAttribute("href")).toBe("#n1");
    expect(one(doc, "#c").getAttribute("href")).toBe("https://example.org");
    expect(one(doc, "#d").getAttribute("href")).toBe("mailto:a@example.org");
  });

  it("removes addresses outside the book from what loads by itself", () => {
    const { doc } = clean(
      xhtml(
        `<link rel="stylesheet" href="https://tracker.example/a.css"/>`,
        `<img id="a" src="https://tracker.example/pixel.png"/><img id="b" src="//tracker.example/p.png"/><img id="c" srcset="blob:ok 1x, https://tracker.example/2x.png 2x"/><video id="d" poster="http://tracker.example/p.png"/><img id="e" src="blob:local-image"/><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image id="f" xlink:href="https://tracker.example/i.png"/><image id="g" href="ftp://tracker.example/i.png"/></svg>`,
      ),
    );
    expect(one(doc, "link").hasAttribute("href")).toBe(false);
    for (const id of ["a", "b"]) expect(one(doc, `#${id}`).hasAttribute("src")).toBe(false);
    expect(one(doc, "#c").hasAttribute("srcset")).toBe(false);
    expect(one(doc, "#d").hasAttribute("poster")).toBe(false);
    expect(one(doc, "#e").getAttribute("src")).toBe("blob:local-image");
    expect(one(doc, "#f").getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBeNull();
    expect(one(doc, "#g").hasAttribute("href")).toBe(false);
  });

  it("turns forms into plain blocks, keeping their content", () => {
    const { doc } = clean(xhtml("", `<form action="https://evil.example" id="f"><p>Inside</p><button formaction="https://evil.example">Go</button></form>`));
    expect(tags(doc)).toEqual(["div", "p", "button"]);
    expect(one(doc, "#f").hasAttribute("action")).toBe(false);
    expect(one(doc, "button").hasAttribute("formaction")).toBe(false);
    expect(one(doc, "p").textContent).toBe("Inside");
  });

  it("replaces embedded pages and plugins with plain elements, keeping the fallback", () => {
    const { doc } = clean(
      xhtml("", `<iframe src="https://evil.example"/><object data="x.swf"><p>fallback</p></object><embed src="x.swf"/><p>After</p>`),
    );
    expect(tags(doc)).toEqual(["span", "span", "p", "span", "p"]);
    expect(doc.body.textContent).toBe("fallbackAfter");
    expect(Array.from(doc.querySelectorAll("span"), (span) => span.attributes.length)).toEqual([0, 0, 0]);
  });

  it("disarms refresh and base, which would send the page elsewhere", () => {
    const { doc } = clean(
      xhtml(`<meta http-equiv="refresh" content="0;url=https://evil.example"/><base href="https://evil.example/"/>`, "<p>x</p>"),
    );
    expect(one(doc, "meta").hasAttribute("http-equiv")).toBe(false);
    expect(one(doc, "meta").hasAttribute("content")).toBe(false);
    expect(one(doc, "base").hasAttribute("href")).toBe(false);
  });

  it("turns <style> into a sheet the CSP accepts, without remote addresses", () => {
    const { doc, sheets } = clean(
      xhtml(`<style>p { color: red; background: url(https://tracker.example/bg.png) }</style>`, `<p>x</p><style>em { font-weight: bold }</style>`),
    );
    expect(tags(doc)).toEqual(["p", "link"]);
    const links = Array.from(doc.querySelectorAll("link"), (link) => [link.getAttribute("rel"), link.getAttribute("href")]);
    expect(links).toEqual([
      ["stylesheet", "blob:css-1"],
      ["stylesheet", "blob:css-2"],
    ]);
    expect(sheets[0]).toContain("color: red");
    expect(sheets[0]).not.toContain("tracker.example");
  });

  it("moves inline styles aside for the app to apply, without remote addresses", () => {
    const { doc } = clean(xhtml("", `<p style="color: blue; background: url('https://tracker.example/x.png')">x</p>`));
    const p = one(doc, "p");
    expect(p.hasAttribute("style")).toBe(false);
    expect(p.getAttribute("data-ry-style")).toContain("color: blue");
    expect(p.getAttribute("data-ry-style")).not.toContain("tracker.example");
  });

  it("drops XSL and other processing instructions that load files", () => {
    const { out } = clean(`<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="evil.xsl"?>${xhtml("", "<p>x</p>").replace(/^<\?xml[^>]*\?>/, "")}`);
    expect(out).not.toContain("xml-stylesheet");
  });

  it("keeps the body's elements in the same order, so every CFI still points to the same place", () => {
    const body = `<h1>T</h1><script>x</script><p style="a:b">1<a href="javascript:x">l</a></p><form><p>2</p></form><iframe/><img onerror="x" src="i.png"/><style>p{}</style>`;
    const before = new DOMParser().parseFromString(xhtml("", body), XHTML);
    const { doc } = clean(xhtml("", body));
    expect(tags(doc).length).toBe(tags(before).length);
    expect(doc.body.textContent).toBe("T1l2");
  });

  it("cleans a plain SVG document", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>y()</script><a href="javascript:z()"><text>t</text></a></svg>`;
    const { out } = clean(svg, "image/svg+xml");
    expect(out).not.toMatch(/onload|y\(\)|javascript/);
  });

  it("cleans HTML that is not XHTML", () => {
    const { out } = clean(`<!DOCTYPE html><html><body><img src=x onerror=alert(1)><script>alert(2)</script></body></html>`, "text/html");
    expect(out).not.toMatch(/onerror|alert/);
  });
});

describe("cleanCss", () => {
  it("removes remote addresses and keeps the rest", () => {
    const css = `@import url("https://tracker.example/a.css"); @import 'http://tracker.example/b.css'; p { background: url(blob:ok) } @font-face { src: url(//tracker.example/f.woff) }`;
    const out = cleanCss(css);
    expect(out).not.toContain("tracker.example");
    expect(out).toContain("url(blob:ok)");
  });
});
