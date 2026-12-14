// Files pdf.js asks for while reading a PDF: CMaps (CJK text) and the standard fonts.
// The CSP has no `connect-src 'self'`, so they cannot be fetched. Each one is built into
// its own small script instead (base64, loaded on demand, allowed by script-src 'self').

type Loader = () => Promise<string>;

const CMAPS = import.meta.glob<string>("../../../node_modules/pdfjs-dist/cmaps/*.bcmap", {
  query: "?inline",
  import: "default",
});
// Only the Foxit fonts (BSD). The Liberation ones (GPL v2) are left out; see NOTICE.
const FONTS = import.meta.glob<string>("../../../node_modules/pdfjs-dist/standard_fonts/Foxit*.pfb", {
  query: "?inline",
  import: "default",
});

const byName = (files: Record<string, Loader>) =>
  new Map(Object.entries(files).map(([path, load]) => [path.slice(path.lastIndexOf("/") + 1), load]));

const FILES: Record<string, Map<string, Loader>> = {
  cMapUrl: byName(CMAPS),
  standardFontDataUrl: byName(FONTS),
};

/**
 * Where the JavaScript JPEG 2000 and JBIG2 decoders live. The worker imports them by name
 * from here; vite.config.ts copies them into the build.
 */
export const DECODERS_URL = import.meta.env.DEV ? "/node_modules/pdfjs-dist/wasm/" : "/pdfjs/";

function decode(dataUrl: string): Uint8Array {
  const text = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
  return bytes;
}

/** Stands in for pdf.js's fetch-based factory (the `BinaryDataFactory` option). */
export class BundledData {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const load = FILES[kind]?.get(filename);
    if (!load) throw new Error(`No bundled ${kind} file: ${filename}`);
    return decode(await load());
  }
}
