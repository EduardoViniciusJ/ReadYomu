// Development only: reads a .epub in the browser, as Rust will do (T15).
// Enough for real books (stored and deflated entries); no ZIP64, no encryption.

export async function unzip(data: ArrayBuffer): Promise<Map<string, ArrayBuffer>> {
  const view = new DataView(data);
  const end = findEndOfDirectory(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, ArrayBuffer>();
  for (let index = 0; index < count; index++) {
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(data, at + 46, nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = data.slice(start, start + compressed);
    if (!name.endsWith("/")) files.set(name, method === 8 ? await inflate(raw) : raw);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function findEndOfDirectory(view: DataView): number {
  for (let at = view.byteLength - 22; at >= 0; at--) {
    if (view.getUint32(at, true) === 0x06054b50) return at;
  }
  throw new Error("not a zip file");
}

function inflate(raw: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).arrayBuffer();
}
