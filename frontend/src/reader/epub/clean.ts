// Cleaning of book content at display time (T10): a reinforcement, behind the
// sandbox and the CSP. It never adds or removes elements in the body, so CFIs
// stay valid: it empties, renames or replaces one element by another.

const XLINK = "http://www.w3.org/1999/xlink";
const XHTML = "http://www.w3.org/1999/xhtml";
/** Elements that embed another page or a plugin; each becomes a plain <span>. */
const EMBEDS = new Set(["iframe", "frame", "frameset", "object", "embed", "applet", "portal", "fencedframe"]);
/** Attributes whose address the browser loads by itself. */
const LOADED = ["src", "srcset", "poster", "data", "background", "lowsrc", "dynsrc"];
/** Schemes a link may keep; the app still asks before opening one (TODO in EpubView). */
const LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);

/** Cleans an (X)HTML or SVG document; `styleUrl` turns CSS into a `blob:` URL. */
export function cleanMarkup(markup: string, type: string, styleUrl: (css: string) => string): string {
  const doc = new DOMParser().parseFromString(markup, parserType(type));
  dropProcessingInstructions(doc);
  for (const el of Array.from(doc.querySelectorAll("*"))) cleanElement(el, styleUrl);
  return new XMLSerializer().serializeToString(doc);
}

/** Drops addresses outside the book from a style sheet. */
export function cleanCss(css: string): string {
  return css
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (rule, _quote, url: string) => (loadsFromOutside(url) ? 'url("")' : rule))
    .replace(/@import\s+(['"])(.*?)\1/gi, (rule, _quote, url: string) => (loadsFromOutside(url) ? '@import ""' : rule));
}

function parserType(type: string): DOMParserSupportedType {
  if (type.includes("svg")) return "image/svg+xml";
  if (type === "text/html") return "text/html";
  if (type.includes("xhtml")) return "application/xhtml+xml";
  return "application/xml";
}

function dropProcessingInstructions(doc: Document) {
  for (const node of Array.from(doc.childNodes)) {
    if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) node.remove();
  }
}

function cleanElement(el: Element, styleUrl: (css: string) => string) {
  const name = el.localName;
  if (name === "script") return emptyScript(el);
  if (name === "style") return void el.replaceWith(styleLink(el, styleUrl));
  if (EMBEDS.has(name)) return void el.replaceWith(renamed(el, "span", false));
  cleanAttributes(el);
  if (name === "form") el.replaceWith(renamed(el, "div", true));
  else if (name === "meta" && el.hasAttribute("http-equiv")) removeAll(el, ["http-equiv", "content"]);
  else if (name === "base") el.removeAttribute("href");
  else if (/href/i.test(el.getAttribute("attributeName") ?? "")) removeAll(el, ["attributeName", "from", "to", "by", "values"]);
}

function removeAll(el: Element, names: string[]) {
  for (const name of names) el.removeAttribute(name);
}

function emptyScript(script: Element) {
  script.textContent = "";
  for (const { name } of Array.from(script.attributes)) script.removeAttribute(name);
}

function cleanAttributes(el: Element) {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.localName.toLowerCase();
    if (name.startsWith("on") || name === "action" || name === "formaction") el.removeAttributeNode(attr);
    else if (name === "style") moveStyle(el, attr);
    else if (LOADED.includes(name) && loadedFromOutside(attr.value, name)) el.removeAttributeNode(attr);
    else if (name === "href" && !hrefAllowed(el, attr)) el.removeAttributeNode(attr);
  }
}

function loadedFromOutside(value: string, name: string): boolean {
  if (name !== "srcset") return loadsFromOutside(value);
  return value.split(",").some((candidate) => loadsFromOutside(candidate.trim().split(/\s+/)[0] ?? ""));
}

/** A link (HTML or SVG <a>) may point inside the book or to the web; anything else that loads must be inside. */
function hrefAllowed(el: Element, attr: Attr): boolean {
  const scheme = schemeOf(attr.value);
  if (el.localName === "a") return scheme === null || LINK_SCHEMES.has(scheme);
  if (attr.namespaceURI !== null && attr.namespaceURI !== XLINK) return true;
  return !loadsFromOutside(attr.value);
}

/** The CSP blocks style attributes; EpubView applies this one through the CSSOM. */
function moveStyle(el: Element, attr: Attr) {
  el.setAttribute("data-ry-style", cleanCss(attr.value));
  el.removeAttributeNode(attr);
}

function styleLink(style: Element, styleUrl: (css: string) => string): Element {
  const link = style.ownerDocument.createElementNS(style.namespaceURI ?? XHTML, "link");
  link.setAttribute("rel", "stylesheet");
  link.setAttribute("href", styleUrl(cleanCss(style.textContent ?? "")));
  return link;
}

/** The same place in the tree with another name: the children move, the attributes only if `keepAttributes`. */
function renamed(el: Element, name: string, keepAttributes: boolean): Element {
  const next = el.ownerDocument.createElementNS(el.namespaceURI ?? XHTML, name);
  if (keepAttributes) for (const attr of Array.from(el.attributes)) next.setAttributeNode(attr.cloneNode() as Attr);
  next.append(...Array.from(el.childNodes));
  return next;
}

/** Only `blob:` addresses (made by the app) and paths inside the book may load. */
export function loadsFromOutside(url: string): boolean {
  const scheme = schemeOf(url);
  return scheme !== null ? scheme !== "blob:" : /^\s*[\\/]{2}/.test(url);
}

/** The scheme as a browser reads it: lower case, ignoring the spaces and control characters it strips. */
function schemeOf(url: string): string | null {
  const compact = url.replace(/[\u0000-\u0020]/g, "").toLowerCase();
  return /^[a-z][a-z0-9+.-]*:/.exec(compact)?.[0] ?? null;
}
