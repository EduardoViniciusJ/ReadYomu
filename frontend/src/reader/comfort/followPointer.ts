/**
 * The pointer over a page inside a frame: its events stay in the frame, and its
 * positions are counted from the corner of the frame.
 */
export function followPointer(doc: Document, move: (clientY: number) => void) {
  const report = ({ clientY }: MouseEvent) => {
    const top = doc.defaultView?.frameElement?.getBoundingClientRect().top ?? 0;
    move(top + clientY);
  };
  doc.addEventListener("pointermove", report, { passive: true });
}
