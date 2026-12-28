import { fontRules } from "./fonts";
import { isReduced, paintBoard, scaleFor } from "./png";
import type { Scene } from "./scene";
import { boardSvg } from "./svg";

export type BoardFormat = "png" | "svg";

export interface BoardExport {
  bytes: Uint8Array;
  /** The PNG has less detail than usual: the board is too big. */
  reduced: boolean;
  /** Some picture could not be opened. */
  incomplete: boolean;
}

type ReadPicture = (id: string) => Promise<Blob>;

export async function exportBoard(scene: Scene, format: BoardFormat, read: ReadPicture): Promise<BoardExport> {
  return format === "svg" ? toSvg(scene, read) : toPng(scene, read);
}

async function toPng(scene: Scene, read: ReadPicture): Promise<BoardExport> {
  const scale = scaleFor(scene.bounds);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(scene.bounds.w * scale);
  canvas.height = Math.round(scene.bounds.h * scale);
  let incomplete = false;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    await paintBoard(context, scene, scale, (id) =>
      read(id).then(createImageBitmap).catch(() => {
        incomplete = true;
        return null;
      }),
    );
    return { bytes: await bytesOf(await blobOf(canvas)), reduced: isReduced(scale), incomplete };
  } finally {
    canvas.width = 0;
  }
}

async function toSvg(scene: Scene, read: ReadPicture): Promise<BoardExport> {
  const pictures = new Map<string, string>();
  const wanted = new Set(scene.items.flatMap((item) => (item.kind === "picture" ? [item.id] : [])));
  let incomplete = false;
  for (const id of wanted) {
    try {
      pictures.set(id, await addressOf(await common(await read(id))));
    } catch {
      incomplete = true;
    }
  }
  const svg = boardSvg(scene, { fonts: await fontRules(scene), pictures });
  return { bytes: new TextEncoder().encode(svg), reduced: false, incomplete };
}

/** Programs that open an SVG may not know WebP. */
async function common(blob: Blob): Promise<Blob> {
  if (blob.type !== "image/webp") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return blobOf(canvas);
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

const blobOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/png"));

const addressOf = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
