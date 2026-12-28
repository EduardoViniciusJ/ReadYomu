import type { PageRect, PageTurn } from "../../contracts";
import { free } from "./darkImages";
import type { PdfDocument } from "./engine";
import { isSideways, type Piece } from "./pieces";

/** In pixels: a page of a book can still be read with the board at twice its size. */
const SIZE = { width: 1_200, height: 2_000 };
/** A PNG keeps the letters sharp; a scanned page would be too heavy in it. */
const HEAVY = 2 * 1024 * 1024;

/** The page in its own colors, without what the user marked; of `shown`, only the part on screen, turned as there. */
export async function photoOf(doc: PdfDocument, index: number, shown?: Pick<Piece, "turn" | "area">): Promise<Uint8Array> {
  const page = await doc.page(index);
  const canvas = document.createElement("canvas");
  let upright = canvas;
  try {
    const { turn, area } = shown ?? { turn: 0 };
    const [across, down] = [page.size.width * (area?.w ?? 1), page.size.height * (area?.h ?? 1)];
    const [width, height] = isSideways(turn) ? [down, across] : [across, down];
    const scale = Math.min(SIZE.width / width, SIZE.height / height);
    const part: [findImages?: boolean, area?: PageRect] = area ? [false, area] : [];
    // The page is drawn in the pixels of this screen: the photo is the same on any.
    await page.draw(scale / (window.devicePixelRatio || 1), canvas, null, ...part).done;
    if (turn !== 0) upright = turned(canvas, turn);
    const png = await blobOf(upright, "image/png");
    const blob = png.size > HEAVY ? await blobOf(upright, "image/jpeg") : png;
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    page.release();
    for (const used of new Set([canvas, upright])) free(used);
  }
}

function turned(from: HTMLCanvasElement, turn: PageTurn): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = isSideways(turn) ? [from.height, from.width] : [from.width, from.height];
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no photo");
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((turn * Math.PI) / 180);
  context.drawImage(from, -from.width / 2, -from.height / 2);
  return canvas;
}

const blobOf = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no photo"))), type, 0.9));
