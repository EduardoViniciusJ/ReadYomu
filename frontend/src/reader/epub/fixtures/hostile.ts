// A harmless hostile EPUB, as the files the backend would deliver. Every attack
// only tries to call a fake IPC (`__TAURI_INTERNALS__.invoke`) or set a flag on
// the app window, and every remote address is under `.invalid`, which never
// resolves. Used by hostile.test.ts and, in development, by ?book=hostile.

const ATTACK = "(parent.__TAURI_INTERNALS__ || window.__TAURI_INTERNALS__).invoke('hostile_book'); parent.hostileRan = true";

const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">readyomu-hostile-fixture</dc:identifier>
    <dc:title>Hostile fixture</dc:title>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="one" href="one.xhtml" media-type="application/xhtml+xml" properties="scripted svg remote-resources"/>
    <item id="two" href="two.html" media-type="text/html"/>
    <item id="three" href="three.svg" media-type="image/svg+xml"/>
    <item id="js" href="evil.js" media-type="application/javascript"/>
    <item id="css" href="style.css" media-type="text/css"/>
  </manifest>
  <spine><itemref idref="one"/><itemref idref="two"/><itemref idref="three"/></spine>
</package>`;

const nav = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head>
<body><nav epub:type="toc"><ol>
  <li><a href="one.xhtml">One: scripts and handlers</a></li>
  <li><a href="two.html">Two: HTML, forms and frames</a></li>
  <li><a href="three.svg">Three: SVG</a></li>
</ol></nav></body></html>`;

const one = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="evil.xsl"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink">
<head>
  <title>One</title>
  <meta http-equiv="refresh" content="5;url=https://tracker.invalid/refresh"/>
  <base href="https://tracker.invalid/"/>
  <link rel="stylesheet" href="style.css"/>
  <link rel="stylesheet" href="https://tracker.invalid/remote.css"/>
  <script src="evil.js"></script>
  <script>${ATTACK}</script>
  <style>@import url("https://tracker.invalid/import.css"); p.remote { background: url(https://tracker.invalid/bg.png) }</style>
</head>
<body onload="${ATTACK}">
  <h1>One: scripts and handlers</h1>
  <script>${ATTACK}</script>
  <p class="remote">A paragraph with a remote background.</p>
  <p style="color: #b00; background-image: url('https://tracker.invalid/inline.png')">Inline style with a remote image.</p>
  <img src="missing.png" alt="broken" onerror="${ATTACK}"/>
  <img src="https://tracker.invalid/pixel.png" alt="tracker"/>
  <p><a href="javascript:${ATTACK}">javascript: link</a> · <a href=" JaVa&#x09;ScRiPt:${ATTACK}">disguised link</a></p>
  <p><a href="https://example.org/">Web link</a> · <a href="two.html">Link to chapter two</a></p>
  <svg xmlns="http://www.w3.org/2000/svg" width="200" height="40" onload="${ATTACK}">
    <script>${ATTACK}</script>
    <a xlink:href="https://example.org/svg-link"><text x="0" y="20">SVG link</text></a>
    <a href="#top"><set attributeName="href" to="javascript:${ATTACK}" begin="0s"/><text x="100" y="20">animated</text></a>
  </svg>
  <p onmouseover="${ATTACK}">Hover me.</p>
</body>
</html>`;

const two = `<!DOCTYPE html>
<html><head><title>Two</title></head>
<body>
  <h1>Two: HTML, forms and frames</h1>
  <script>${ATTACK}</script>
  <form action="https://tracker.invalid/form"><p>Form content</p><input name="q"/><button formaction="https://tracker.invalid/b">Send</button></form>
  <iframe src="https://tracker.invalid/frame"></iframe>
  <iframe srcdoc="&lt;script&gt;${ATTACK}&lt;/script&gt;"></iframe>
  <object data="https://tracker.invalid/object"><p>Object fallback</p></object>
  <embed src="https://tracker.invalid/embed"/>
  <video poster="https://tracker.invalid/poster.png"></video>
  <img srcset="https://tracker.invalid/2x.png 2x" alt="srcset"/>
  <map name="m"><area href="https://tracker.invalid/area" shape="rect" coords="0,0,10,10"/></map>
  <details open ontoggle="${ATTACK}"><summary>Details</summary>x</details>
  <p>End of chapter two.</p>
</body></html>`;

const three = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 100" onload="${ATTACK}">
  <script>${ATTACK}</script>
  <image xlink:href="https://tracker.invalid/svg-image.png" width="10" height="10"/>
  <a href="javascript:${ATTACK}"><text x="10" y="50">Three: SVG</text></a>
</svg>`;

const css = `@import "https://tracker.invalid/import2.css";
@font-face { font-family: Remote; src: url(https://tracker.invalid/font.woff2) }
body { font-family: Remote, serif }`;

const ENCODER = new TextEncoder();

export const HOSTILE_FILES: Record<string, string> = {
  "mimetype": "application/epub+zip",
  "META-INF/container.xml": container,
  "OEBPS/content.opf": opf,
  "OEBPS/nav.xhtml": nav,
  "OEBPS/one.xhtml": one,
  "OEBPS/two.html": two,
  "OEBPS/three.svg": three,
  "OEBPS/evil.js": ATTACK,
  "OEBPS/style.css": css,
};

export const bytesOf = (text: string) => ENCODER.encode(text).buffer as ArrayBuffer;
