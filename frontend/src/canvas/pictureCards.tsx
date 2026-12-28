import type { NodeProps } from "@xyflow/react";
import { useState } from "react";
import { Field, Passage, points, Resizer, useActions } from "./cards";
import type { FlowNode } from "./flow";
import { cardPaint } from "./paint";
import { usePicture } from "./pictures";

/** `data-loading`: exporting waits for it. */
function Picture({ id, name }: { id: string; name: string }) {
  const { t, pictures } = useActions();
  const address = usePicture(pictures, id);
  const [broken, setBroken] = useState(false);
  if (address === undefined || broken) {
    return (
      <p role="note" className="m-auto p-3 text-center text-muted-foreground">
        {t.imageMissing}
      </p>
    );
  }
  if (!address) return <p data-loading className="m-auto p-3 text-muted-foreground">{t.loadingImage}</p>;
  return <img src={address} alt={name} data-picture={id} draggable={false} decoding="async" onError={() => setBroken(true)} />;
}

/** The page of the book as it was pulled: its photo or its text. */
export function PageCard({ data: { node }, selected }: NodeProps<FlowNode>) {
  const { t } = useActions();
  return (
    <>
      <Resizer visible={selected} />
      <div className={`canvas-card ${node.color ? "canvas-paint" : ""}`} style={cardPaint(node.color)} data-color={node.color ?? undefined}>
        {node.imageId ? (
          <div className="canvas-photo flex min-h-0 flex-1">
            <Picture key={node.imageId} id={node.imageId} name={t.pageCard} />
          </div>
        ) : (
          <div className={`min-h-0 flex-1 ${selected ? "nowheel overflow-y-auto" : "overflow-hidden"}`}>
            <p className={node.body ? "font-serif whitespace-pre-line wrap-anywhere" : "text-muted-foreground"}>{node.body || t.pageWithoutText}</p>
          </div>
        )}
        {node.place && <Passage node={node} at={node.place} />}
      </div>
      {points}
    </>
  );
}

export function PictureCard({ data: { node }, selected }: NodeProps<FlowNode>) {
  const { t } = useActions();
  return (
    <>
      <Resizer visible={selected} sameShape />
      <div className={`canvas-card canvas-picture ${node.color ? "canvas-paint" : ""}`} style={cardPaint(node.color)} data-color={node.color ?? undefined}>
        {node.imageId && <Picture key={node.imageId} id={node.imageId} name={t.imageCard} />}
      </div>
      {points}
    </>
  );
}

/** In a square of 100, stretched to the card. */
const OUTLINES = { rectangle: "M0 0H100V100H0Z", ellipse: "M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z", diamond: "M50 0L100 50L50 100L0 50Z" };

export function ShapeCard({ id, data: { node }, selected }: NodeProps<FlowNode>) {
  const { t, editing, onText, onEdit } = useActions();
  const shape = node.shape ?? "rectangle";
  return (
    <>
      <Resizer visible={selected} />
      <div className={`canvas-shape ${node.color ? "canvas-paint" : ""}`} style={cardPaint(node.color)} data-color={node.color ?? undefined} data-shape={shape}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={OUTLINES[shape]} vectorEffect="non-scaling-stroke" />
        </svg>
        {editing === id ? (
          <div className="canvas-shape-text h-full">
            <Field label={t.shapeText} text={node.body} onText={(text, mark) => onText(id, text, mark)} onDone={() => onEdit(null)} lines />
          </div>
        ) : (
          node.body && <div className={`canvas-shape-text ${selected ? "nowheel overflow-y-auto" : "overflow-hidden"}`}><p className="whitespace-pre-line wrap-anywhere">{node.body}</p></div>
        )}
      </div>
      {points}
    </>
  );
}
