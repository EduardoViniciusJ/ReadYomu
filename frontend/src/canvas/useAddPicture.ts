import { type ClipboardEvent, useEffect, useRef, useState } from "react";
import type { CanvasPicture, CanvasStore } from "../contracts";
import { asSeen, type Pictures } from "./pictures";

/** Pictures the user chooses or pastes. One at a time. */
export function useAddPicture(store: CanvasStore, bookId: string, pictures: Pictures, onAdded: (picture: CanvasPicture) => void, onError: (reason: unknown) => void) {
  const [busy, setBusy] = useState(false);
  // The board changes while the picture is on its way.
  const latest = useRef({ onAdded, onError });
  latest.current = { onAdded, onError };
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const add = async (picture: Promise<CanvasPicture | null>) => {
    setBusy(true);
    try {
      const added = await picture;
      const seen = added && (await asSeen(pictures, added));
      if (seen && !gone.current) latest.current.onAdded(seen);
    } catch (reason) {
      if (!gone.current) latest.current.onError(reason);
    } finally {
      setBusy(false);
    }
  };
  const choose = () => void add(store.chooseCanvasImage(bookId));
  const onPaste = (event: ClipboardEvent) => {
    // In a text being written, it is the text's.
    if (busy || (event.target instanceof Element && event.target.closest("input, textarea"))) return;
    const file = [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    void add(file.arrayBuffer().then((bytes) => store.addCanvasImage(bookId, new Uint8Array(bytes))));
  };
  return { choose: busy ? null : choose, onPaste };
}
