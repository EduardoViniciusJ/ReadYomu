// Development only: books written for ReadYomu, so they are free to use.

const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

const PARAGRAPHS = [
  "The lighthouse keeper counted the ships the way other people count sheep, and on most nights the counting worked.",
  "In winter the island shrank. The ferry came twice a week, then once, then only when the sea allowed it, and the keeper learned to read the water the way a farmer reads the sky.",
  "She kept a notebook for words she did not know. Some came from the radio, some from the labels on the crates, and some from the letters her brother sent from the mainland, written in a language she was still learning.",
  "“A word you look up three times is a word you keep,” her brother wrote. She did not believe him until the third time she looked up the word for tide.",
  "At dawn the lamp went dark and the gulls took over. She climbed down the hundred and twelve steps, made coffee, and opened the notebook on the kitchen table.",
  "There is a kind of reading that is also listening. The keeper read slowly, aloud, to the empty kitchen, and the kitchen, as kitchens do, listened.",
];

const chapter = (title: string, id: string, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
<h1 id="${id}">${title}</h1>
${PARAGRAPHS.map((text, index) => `<p${index === 0 ? ' class="first"' : ""}>${text}</p>`).join("\n")}
${extra}
${PARAGRAPHS.slice().reverse().map((text) => `<p>${text}</p>`).join("\n")}
</body></html>`;

const lamp = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect x="45" y="40" width="30" height="110" fill="#1845F5"/><polygon points="40,40 80,40 60,10" fill="#F5B700"/></svg>`;

export const SAMPLE_EPUB: Record<string, string> = {
  mimetype: "application/epub+zip",
  "META-INF/container.xml": container,
  "OEBPS/content.opf": `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">readyomu-sample-keeper</dc:identifier>
    <dc:title>The Keeper's Notebook</dc:title>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="three.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="lamp" href="lamp.svg" media-type="image/svg+xml"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine>
</package>`,
  "OEBPS/nav.xhtml": `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head>
<body><nav epub:type="toc"><ol>
  <li><a href="one.xhtml">1. The island</a></li>
  <li><a href="two.xhtml">2. The notebook</a><ol><li><a href="two.xhtml#lamp">The lamp</a></li></ol></li>
  <li><a href="three.xhtml">3. The ferry</a></li>
</ol></nav></body></html>`,
  "OEBPS/one.xhtml": chapter("1. The island", "c1"),
  "OEBPS/two.xhtml": chapter(
    "2. The notebook",
    "c2",
    `<p id="lamp" style="text-align: center"><img src="lamp.svg" alt="The lamp" style="width: 6em"/></p>
<p>See <a href="three.xhtml">the next chapter</a> or <a href="https://example.org/">a web page</a>, which asks before it opens.</p>
<p>The lamp turned once every ten seconds<a epub:type="noteref" href="#n1">1</a>, and nobody on the island needed a clock.</p>
<aside epub:type="footnote" id="n1"><p>Older keepers counted the turns <em>aloud</em>. The habit stayed long after the <strong>first clock</strong> arrived.</p></aside>`,
  ),
  "OEBPS/three.xhtml": chapter("3. The ferry", "c3"),
  "OEBPS/style.css": `body { font-family: Georgia, serif; line-height: 1.6 } h1 { color: #1845F5 } p.first::first-letter { font-size: 2.4em; float: left; line-height: 1 }`,
  "OEBPS/lamp.svg": lamp,
};

export const SAMPLE_TXT = Array.from(
  { length: 8 },
  (_, part) => `PART ${part + 1}\n\n${PARAGRAPHS.map((text) => text.replace(/(.{60}\S*) /g, "$1\n")).join("\n\n")}`,
).join("\n\n\n");
