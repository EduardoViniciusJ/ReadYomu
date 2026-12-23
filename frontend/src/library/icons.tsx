import type { ComponentType, ReactNode } from "react";

export type IconType = ComponentType;

export function icon(content: ReactNode) {
  return function Icon() {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 fill-none stroke-current stroke-[1.75]" strokeLinecap="round" strokeLinejoin="round">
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
export const BooksIcon = icon(<path d="M4 4h4v16H4ZM8 4h4v16H8ZM13.5 5.5l4-1 3.5 14.5-4 1Z" />);
export const VocabularyIcon = icon(<path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 19a2 2 0 0 1 2-2h13M9 13l3-7 3 7M10 11h4" />);
export const StatisticsIcon = icon(<path d="M4 20h16M7 16v-4M12 16V5M17 16V9" />);
export const GearIcon = icon(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" />
    <circle cx="12" cy="12" r="6.5" />
  </>,
);
export const FolderIcon = icon(<path d="M3 6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = icon(<path d="M5 12h14" />);
export const ImportIcon = icon(<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />);
export const ExportIcon = icon(<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />);
export const EditIcon = icon(<path d="m15 5 4 4L8 20H4v-4ZM13 7l4 4" />);
export const TrashIcon = icon(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />);
export const GlobeIcon = icon(<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3.5 6 3.5 9S15 18 12 21c-3-3-3.5-6-3.5-9S9 6 12 3Z" />);
export const ThemeIcon = icon(<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />);
export const RefreshIcon = icon(<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5" />);
export const InfoIcon = icon(<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5M12 8v.01" />);
export const ChevronIcon = icon(<path d="m9 6 6 6-6 6" />);
export const CalendarIcon = icon(<path d="M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4" />);
export const StreakIcon = icon(<path d="M4 12h3l2.5-6 4 12 2.5-6h4" />);
export const TrophyIcon = icon(<path d="M7 4h10v6a5 5 0 0 1-10 0ZM7 6H4v1a4 4 0 0 0 3.5 4M17 6h3v1a4 4 0 0 1-3.5 4M12 15v5M8 20h8" />);
export const ClockIcon = icon(<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3.5 2" />);
export const PagesIcon = icon(<path d="M8 3h8l4 4v10H8ZM16 3v4h4M8 7H4v14h12v-4" />);
export const TargetIcon = icon(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <path d="M12 12v.01" />
  </>,
);
export const TerminalIcon = icon(<path d="M3 5h18v14H3ZM7 9l3 3-3 3M13 15h4" />);
export const PlayIcon = icon(<path d="M7 4.5v15L19 12Z" />);
export const SignInIcon = icon(<path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M4 12h11M11 8l4 4-4 4" />);
export const SparkIcon = icon(<path d="M12 3c.8 5 3 7.2 9 9-6 1.8-8.2 4-9 9-.8-5-3-7.2-9-9 6-1.8 8.2-4 9-9Z" />);
