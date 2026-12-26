// Drawn here because they change with the value they show; the other icons are from lucide-react.

/** Lines of text closer or farther apart: `lines` fit in the same height. */
export function SpacingIcon({ lines }: { lines: number }) {
  const gap = 16 / (lines - 1);
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-[1.75]">
      {Array.from({ length: lines }, (_, line) => (
        <path key={line} d={`M5 ${4 + line * gap}h14`} />
      ))}
    </svg>
  );
}

/** One or two columns of text on a page; `auto` adds arrows for a window that grows. */
export function ColumnsIcon({ count }: { count: 1 | 2 | "auto" }) {
  const columns = count === 1 ? [[6, 12]] : [[4, 7], [13, 7]];
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-[1.75]">
      {columns.flatMap(([left = 0, width = 0]) =>
        (count === "auto" ? [6, 10, 14] : [6, 10, 14, 18]).map((y) => <path key={`${left} ${y}`} d={`M${left} ${y}h${width}`} />),
      )}
      {count === "auto" && <path d="M3 20h18M3 20l2-2M3 20l2 2M21 20l-2-2M21 20l-2 2" />}
    </svg>
  );
}

/** A column of text `lines` units wide. */
export function LinesIcon({ lines }: { lines: number }) {
  const left = 12 - lines / 2;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-[1.75]">
      {[6, 10, 14, 18].map((y) => (
        <path key={y} d={`M${left} ${y}h${lines}`} />
      ))}
    </svg>
  );
}
