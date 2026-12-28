import { expect, it } from "vitest";
import { textOfRange } from "./rangeText";

function rangeOf(html: string): Range {
  const page = new DOMParser().parseFromString(html, "text/html");
  const range = page.createRange();
  range.selectNodeContents(page.body);
  return range;
}

it("reads a paragraph a line, whatever the line breaks in the file", () => {
  expect(textOfRange(rangeOf("<h1>Capítulo 1</h1><p>Uma  noite\n   destas, <em>vindo</em> da cidade</p><div><p>Outro.</p></div>"))).toBe("Capítulo 1\nUma noite destas, vindo da cidade\nOutro.");
  expect(textOfRange(rangeOf("verso um<br>verso dois"))).toBe("verso um\nverso dois");
});

it("leaves out what the reader does not see, and reads nothing from a picture", () => {
  expect(textOfRange(rangeOf("<style>p{}</style><p>a</p><script>b()</script>"))).toBe("a");
  expect(textOfRange(rangeOf("<img src='x.png'>"))).toBe("");
});

it("reads only the part on screen, also when it starts in the middle of a paragraph", () => {
  const range = rangeOf("<p>primeiro parágrafo</p><p>segundo parágrafo</p>");
  const [first, second] = range.startContainer.childNodes;
  range.setStart(first?.firstChild as Node, 9);
  range.setEnd(second?.firstChild as Node, 7);
  expect(textOfRange(range)).toBe("parágrafo\nsegundo");
});

it("keeps the cells of a table apart, a row a line", () => {
  const table = "<table><caption>Obras</caption><thead><tr><th>Título</th><th>Ano</th></tr></thead><tbody><tr><td>Dom Casmurro</td><td>1899</td></tr></tbody></table>";
  expect(textOfRange(rangeOf(table))).toBe("Obras\nTítulo Ano\nDom Casmurro 1899");
});
