import { useEffect, useMemo, useState } from "react";
import type { CanvasPicture, CanvasStore } from "../contracts";

/** How many no card shows stay in memory: going back and forth on the board does not read them again. */
const KEPT = 30;

/** The pictures of a board. Each is read once, when the first card that shows it is on screen. */
export interface Pictures {
  /** Its `blob:` address. Whoever takes it gives it back with `leave`. */
  take(id: string): Promise<string>;
  leave(id: string): void;
  read(id: string): Promise<Blob>;
}

/** The kind of a picture Rust accepted, by its first bytes. */
export const typeOf = ([first]: Uint8Array) =>
  first === 0x89 ? "image/png" : first === 0xff ? "image/jpeg" : first === 0x47 ? "image/gif" : "image/webp";

export function usePictures(store: CanvasStore, bookId: string): Pictures {
  const all = useMemo(() => createPictures(store, bookId), [store, bookId]);
  useEffect(() => () => all.forget(), [all]);
  return all;
}

export const createPictures = (store: Pick<CanvasStore, "readCanvasImage">, bookId: string) =>
  keepPictures((id) => store.readCanvasImage(bookId, id));

export function keepPictures(readBytes: (id: string) => Promise<ArrayBuffer>): Pictures & { forget(): void } {
  // In the order they were last left.
  const known = new Map<string, { address: Promise<string>; cards: number }>();
  const read = async (id: string) => {
    const bytes = new Uint8Array(await readBytes(id));
    return new Blob([bytes], { type: typeOf(bytes) });
  };
  const drop = (id: string) => {
    void known.get(id)?.address.then(URL.revokeObjectURL, () => {});
    known.delete(id);
  };
  return {
    read,
    take(id) {
      const old = known.get(id);
      if (old) {
        old.cards++;
        return old.address;
      }
      const picture = { address: read(id).then((blob) => URL.createObjectURL(blob)), cards: 1 };
      known.set(id, picture);
      // The next card tries again.
      picture.address.catch(() => known.get(id) === picture && known.delete(id));
      return picture.address;
    },
    leave(id) {
      const picture = known.get(id);
      if (!picture || --picture.cards > 0) return;
      known.delete(id);
      known.set(id, picture);
      const unused = [...known].filter(([, { cards }]) => cards <= 0);
      unused.slice(0, Math.max(0, unused.length - KEPT)).forEach(([old]) => drop(old));
    },
    forget: () => [...known.keys()].forEach(drop),
  };
}

/** The size as it is seen: a photo may say "turn me", and Rust reads only the sides in its bytes. */
export async function asSeen(pictures: Pictures, picture: CanvasPicture): Promise<CanvasPicture> {
  try {
    const image = new Image();
    image.src = await pictures.take(picture.id);
    await image.decode();
    return { ...picture, width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    // The card says it cannot be opened.
    return picture;
  } finally {
    pictures.leave(picture.id);
  }
}

/** The address of a picture while the card is on screen: null until it comes, `undefined` if it does not. */
export function usePicture(pictures: Pictures, id: string): string | null | undefined {
  const [address, setAddress] = useState<string | null | undefined>(null);
  useEffect(() => {
    let gone = false;
    setAddress(null);
    pictures.take(id).then(
      (taken) => !gone && setAddress(taken),
      () => !gone && setAddress(undefined),
    );
    return () => {
      gone = true;
      pictures.leave(id);
    };
  }, [pictures, id]);
  return address;
}
