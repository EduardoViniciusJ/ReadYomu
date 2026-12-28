import { type RefObject, useEffect, useRef, useState } from "react";
import type { Canvas, CanvasStore } from "../contracts";
import type { MessageKey } from "../i18n";
import type { BoardFormat } from "./export/exportBoard";
import type { Scene } from "./export/scene";
import type { Pictures } from "./pictures";

/** For what the board still has to draw or to read. */
const PATIENCE_MS = 20_000;

interface Options {
  frame: RefObject<HTMLElement | null>;
  canvas: Canvas;
  store: CanvasStore;
  bookId: string;
  pictures: Pictures;
  onDone: (key: MessageKey) => void;
  onError: (reason: unknown) => void;
}

/** The whole board in a file. While `format` is set, the board draws all its cards, not only the ones on screen. */
export function useExport(options: Options) {
  const [format, setFormat] = useState<BoardFormat | null>(null);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!format) return;
    let gone = false;
    const run = async () => {
      const { exportBoard } = await import("./export/exportBoard");
      const { readBoard } = await import("./export/readBoard");
      const { frame, canvas, store, bookId, pictures } = latest.current;
      const element = frame.current;
      if (!element) return;
      await drawn(element, canvas, () => gone);
      if (gone) return;
      const now = latest.current.canvas;
      const partly = !hasAll(element, now);
      const scene = readBoard(element, now);
      if (!scene) return;
      const { bytes, reduced, incomplete } = await exportBoard(scene, format, pictures.read);
      if (gone || !(await store.exportCanvas(bookId, bytes)) || gone) return;
      const without = incomplete || !hasPictures(scene, now);
      latest.current.onDone(partly ? "canvasExportedPartly" : without ? "canvasExportedWithout" : reduced ? "canvasExportedSmaller" : "canvasExported");
    };
    run()
      .catch((reason: unknown) => !gone && latest.current.onError(reason))
      .finally(() => !gone && setFormat(null));
    return () => {
      gone = true;
    };
  }, [format]);

  return { exporting: format !== null, start: setFormat };
}

/** Every card and every arrow is on the page. An arrow only comes after its two cards were measured. */
const hasAll = (frame: HTMLElement, { nodes, edges }: Canvas) =>
  frame.querySelectorAll(".react-flow__node").length >= nodes.length && frame.querySelectorAll(".react-flow__edge-path[d]").length >= edges.length;

/** A picture that did not open, or is still on its way, left nothing to paint. */
const hasPictures = ({ items }: Scene, { nodes }: Canvas) =>
  items.filter(({ kind }) => kind === "picture").length >= nodes.filter(({ imageId }) => imageId).length;

/** All is on the page, and the pictures came. */
async function drawn(frame: HTMLElement, canvas: Canvas, gone: () => boolean) {
  const end = performance.now() + PATIENCE_MS;
  const isDrawn = () => {
    const pictures = [...frame.querySelectorAll<HTMLImageElement>("img[data-picture]")];
    return hasAll(frame, canvas) && !frame.querySelector("[data-loading]") && pictures.every(({ complete }) => complete);
  };
  do await new Promise((resolve) => setTimeout(resolve, 30));
  while (!gone() && !isDrawn() && performance.now() < end);
}
