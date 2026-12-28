import type { CanvasNode, CanvasPagePlace, CanvasPicture, CanvasShape } from "../contracts";
import { MAX_CARD_TEXT, MIN_CARD, newCard, type Point } from "./model";

/** What was pulled from the page on screen: its photo (PDF) or its text (EPUB and TXT). */
export interface PulledPage {
  place: CanvasPagePlace;
  text: string;
  picture: CanvasPicture | null;
}

const PAGE_WIDTH = 320;
/** Of a page card, around its photo: the sides, and the line that goes to the book. */
const AROUND_PHOTO = { w: 26, h: 48 };
/** The longest side of a picture just added. */
const PICTURE_SIDE = 400;

export function newPage({ place, text, picture }: PulledPage, center: Point): CanvasNode {
  const body = picture ? "" : text.slice(0, MAX_CARD_TEXT);
  const card = newCard(null, center, body);
  const h = picture ? Math.round(((PAGE_WIDTH - AROUND_PHOTO.w) * picture.height) / picture.width) + AROUND_PHOTO.h : card.h;
  return { ...card, ...around(center, { w: PAGE_WIDTH, h: Math.min(h, 800) }), kind: "page", body, place, ...(picture && { imageId: picture.id }) };
}

export function newPicture({ id, width, height }: CanvasPicture, center: Point): CanvasNode {
  const scale = Math.min(1, PICTURE_SIDE / Math.max(width, height));
  const size = { w: Math.max(MIN_CARD.w, Math.round(width * scale)), h: Math.max(MIN_CARD.h, Math.round(height * scale)) };
  return { ...newCard(null, center), ...around(center, size), kind: "image", imageId: id };
}

export function newShape(shape: CanvasShape, center: Point): CanvasNode {
  const size = shape === "rectangle" ? { w: 200, h: 100 } : { w: 200, h: 140 };
  return { ...newCard(null, center), ...around(center, size), kind: "shape", shape };
}

const around = ({ x, y }: Point, { w, h }: { w: number; h: number }) => ({ x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h });
