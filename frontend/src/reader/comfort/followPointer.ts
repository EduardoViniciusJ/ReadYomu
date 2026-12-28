/**
 * The pointer over a page inside a frame: its events stay in the frame, and its
 * positions are counted from the corner of the frame.
 */
export function followPointer(doc: Document, move: (clientY: number, clientX: number) => void) {
  const report = ({ clientX, clientY }: MouseEvent) => {
    const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined;
    const { left, top, width } = frame?.getBoundingClientRect() ?? new DOMRect();
    // A fixed-layout page is drawn smaller or larger than its own size.
    const scale = (frame && width / frame.offsetWidth) || 1;
    move(top + clientY * (Number.isFinite(scale) ? scale : 1), left + clientX * (Number.isFinite(scale) ? scale : 1));
  };
  doc.addEventListener("pointermove", report, { passive: true });
}
