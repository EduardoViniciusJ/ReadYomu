import { icon } from "../library/icons";

export const BackIcon = icon(<path d="M19 12H5M11 6l-6 6 6 6" />);
export const SettingsIcon = icon(<path d="M4 19 9 5h1l5 14M6 14h7M15 19l3-8h1l3 8M16 17h5" />);
export const LanguagesIcon = icon(<path d="M4 7h9M8.5 5v2M6 7c1 4 4 7 7 8M11 7c-1 4-4 7-7 8M14 20l4-9 4 9M15.5 17h5" />);
export const BookmarkIcon = icon(<path d="M7 4h10v16l-5-4-5 4Z" />);
export const CanvasIcon = icon(<path d="M4 4h7v7H4ZM13 13h7v7h-7ZM11 7.5h4.5V13" />);
export const PanelIcon = icon(<path d="M4 5h16v14H4ZM15 5v14" />);
export const FullScreenIcon = icon(<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const PreviousIcon = icon(<path d="m6 15 6-6 6 6" />);
export const NextIcon = icon(<path d="m6 9 6 6 6-6" />);
export const NoteIcon = icon(<path d="M5 4h14v11l-5 5H5ZM19 15h-5v5M8 9h8M8 13h4" />);
export const PaletteIcon = icon(<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5S14 15 15 15h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8ZM7.5 11h.01M10 7h.01M15 7.5h.01" />);
/** An eye crossed out: the AI does not see what comes later. */
export const NoSpoilerIcon = icon(<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6ZM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM4 20 20 4" />);
export const FocusIcon = icon(<path d="M4 6h16M7 12h10M4 18h16" />);
export const HighlightIcon = icon(<path d="m14 5 5 5-8 8H6v-5ZM4 21h16" />);
export const CopyIcon = icon(<path d="M9 9h11v11H9ZM5 15H4V4h11v1" />);
export const DeleteIcon = icon(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />);

/** Lines of text closer or farther apart: `lines` fit in the same height. */
export function SpacingIcon({ lines }: { lines: number }) {
  const gap = 16 / (lines - 1);
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2">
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
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2">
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
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2">
      {[6, 10, 14, 18].map((y) => (
        <path key={y} d={`M${left} ${y}h${lines}`} />
      ))}
    </svg>
  );
}
