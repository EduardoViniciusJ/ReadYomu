import { LayoutGridIcon, ListIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonGroup } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import { NativeSelect } from "../components/ui/native-select";
import type { BookFormat, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import type { CoverSize, View } from "./BookShelf";
import { languageName, type Query, type Sort } from "./query";

interface ToolbarProps {
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  view: View;
  onView: (change: Partial<View>) => void;
  /** Languages of the books in the library. */
  languages: string[];
  language: UiLanguage;
  t: Messages;
}

export function Toolbar({ query, onQuery, view, onView, languages, language, t }: ToolbarProps) {
  const options = optionsOf(languages, language, t);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Filter label={t.filterStatus} value={query.status} options={options.status} onChoose={(status) => onQuery({ status })} />
      <Filter
        label={t.filterLanguage}
        value={query.language}
        options={options.language}
        onChoose={(next) => onQuery({ language: next })}
      />
      <Filter label={t.filterFormat} value={query.format} options={options.format} onChoose={(format) => onQuery({ format })} />
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="text-sm whitespace-nowrap text-muted-foreground">
          {t.sortBy}
        </span>
        <Filter label={t.sortBy} value={query.sort} options={options.sort} onChoose={(sort) => onQuery({ sort })} />
      </div>
      <div className="flex flex-wrap gap-2 xl:ml-auto">
        {view.layout === "grid" && (
          <Filter
            label={t.coverSize}
            value={view.coverSize}
            options={options.coverSize}
            onChoose={(coverSize) => onView({ coverSize })}
          />
        )}
        <ButtonGroup role="group" aria-label={t.layout}>
          <LayoutButton name={t.layoutGrid} active={view.layout === "grid"} onClick={() => onView({ layout: "grid" })}>
            <LayoutGridIcon />
          </LayoutButton>
          <LayoutButton name={t.layoutList} active={view.layout === "list"} onClick={() => onView({ layout: "list" })}>
            <ListIcon />
          </LayoutButton>
        </ButtonGroup>
      </div>
    </div>
  );
}

function optionsOf(languages: string[], language: UiLanguage, t: Messages) {
  const status: Record<Query["status"], string> = {
    all: t.allStatuses,
    reading: t.shelfReading,
    unread: t.shelfUnread,
    finished: t.shelfFinished,
  };
  const format: Record<BookFormat | "all", string> = { all: t.allFormats, epub: "EPUB", pdf: "PDF", txt: "TXT" };
  const sort: Record<Sort, string> = {
    recent: t.sortRecent,
    imported: t.sortImported,
    title: t.sortTitle,
    author: t.sortAuthor,
    progress: t.sortProgress,
  };
  const coverSize: Record<CoverSize, string> = { small: t.coverSmall, medium: t.coverMedium, large: t.coverLarge };
  const names = languages.map((tag) => [tag, languageName(tag, language)]);
  const bookLanguage: Record<string, string> = { all: t.allLanguages, ...Object.fromEntries(names) };
  return { status, format, sort, coverSize, language: bookLanguage };
}

interface FilterProps<T extends string> {
  label: string;
  value: T;
  options: Record<T, string>;
  onChoose: (value: T) => void;
}

function Filter<T extends string>({ label, value, options, onChoose }: FilterProps<T>) {
  return (
    <NativeSelect
      className="max-w-44"
      aria-label={label}
      value={value}
      onChange={(event) => onChoose(event.target.value as T)}
    >
      {Object.entries<string>(options).map(([option, text]) => (
        <option key={option} value={option}>
          {text}
        </option>
      ))}
    </NativeSelect>
  );
}

interface LayoutButtonProps {
  name: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

function LayoutButton({ name, active, onClick, children }: LayoutButtonProps) {
  return (
    <IconButton
      variant="outline"
      chosen={active}
      aria-label={name}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </IconButton>
  );
}
