import type { ReactNode } from "react";

export function icon(content: ReactNode) {
  return function Icon() {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 fill-none stroke-current stroke-2">
        {content}
      </svg>
    );
  };
}

/** The mark of the app, in a tile. */
export function LogoIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1024 1024" className="size-7 shrink-0 fill-none">
      <rect width="1024" height="1024" rx="224" className="fill-primary" />
      <path
        d="M312 752V272h200a136 136 0 0 1 0 272h-80l176 208"
        className="stroke-primary-content"
        strokeWidth="88"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const SearchIcon = icon(<path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 21 21" />);
export const GridIcon = icon(<path d="M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z" />);
export const ListIcon = icon(<path d="M4 6h16M4 12h16M4 18h16" />);
export const UnreadIcon = icon(<circle cx="12" cy="12" r="7" />);
export const ReadingIcon = icon(<path d="M12 6v14M12 6C10 4 6 4 3 5v14c3-1 7-1 9 1 2-2 6-2 9-1V5c-3-1-7-1-9 1Z" />);
export const FinishedIcon = icon(<path d="m4 12 6 6L20 6" />);
export const CloseIcon = icon(<path d="M6 6 18 18M18 6 6 18" />);
export const MoreIcon = icon(<path d="M12 5v.01M12 12v.01M12 19v.01" strokeLinecap="round" strokeWidth="3" />);
