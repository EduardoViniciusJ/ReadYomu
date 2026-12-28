import { ArrowDownUpIcon, BookOpenCheckIcon, FileTextIcon, ImageIcon, LanguagesIcon, LayoutGridIcon, UploadIcon, XIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { MenuButton, MenuChoice, MenuItem, type MenuParts, MenuSeparator, SubMenu } from "../components/ui/menu";
import type { BookFormat, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import type { CoverSize, View } from "./BookShelf";
import { languageName, type Query, type Sort } from "./query";

interface ToolbarProps {
  query: Query;
  /** The title is the one of a collection, so the state is not said there. */
  inCollection: boolean;
  onQuery: (change: Partial<Query>) => void;
  view: View;
  onView: (change: Partial<View>) => void;
  /** Languages of the books in the library. */
  languages: string[];
  onExportNotes: () => void;
  language: UiLanguage;
  t: Messages;
}

/** The orders at hand; the other ones are in the menu. */
const AT_HAND = ["recent", "title", "author"] as const satisfies Sort[];

/** How the books are shown: three orders at hand and everything else in a menu. */
export function Toolbar(props: ToolbarProps) {
  const { query, onQuery, t } = props;
  const options = optionsOf(props);
  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
      <Chosen query={query} inCollection={props.inCollection} onQuery={onQuery} options={options} t={t} />
      <div role="group" aria-label={t.sortBy} className="flex gap-1">
        {AT_HAND.map((sort) => (
          <Button
            key={sort}
            variant="ghost"
            aria-pressed={query.sort === sort}
            chosen={query.sort === sort}
            className={query.sort === sort ? "rounded-full font-semibold" : "rounded-full font-normal text-muted-foreground"}
            onClick={() => onQuery({ sort })}
          >
            {options.sort[sort]}
          </Button>
        ))}
      </div>
      <MenuButton wide label={t.viewOptions} title={t.viewOptions} items={(parts) => <Options {...parts} {...props} options={options} />} />
    </div>
  );
}

type Options = ReturnType<typeof optionsOf>;

function optionsOf({ languages, language, t }: ToolbarProps) {
  const status: Record<Query["status"], string> = { all: t.any, reading: t.shelfReading, unread: t.shelfUnread, finished: t.shelfFinished };
  const format: Record<BookFormat | "all", string> = { all: t.any, epub: "EPUB", pdf: "PDF", txt: "TXT" };
  const sort: Record<Sort, string> = { recent: t.sortRecent, title: t.sortTitle, author: t.sortAuthor, imported: t.sortImported, progress: t.sortProgress };
  const coverSize: Record<CoverSize, string> = { small: t.coverSmall, medium: t.coverMedium, large: t.coverLarge };
  const layout: Record<View["layout"], string> = { grid: t.layoutGrid, list: t.layoutList };
  const bookLanguage: Record<string, string> = { all: t.any, ...Object.fromEntries(languages.map((tag) => [tag, languageName(tag, language)])) };
  return { status, format, sort, coverSize, layout, language: bookLanguage };
}

/** What is on and not seen anywhere else, each with the way to take it off: no book is missing without a reason. */
function Chosen({ query, inCollection, onQuery, options, t }: Pick<ToolbarProps, "query" | "inCollection" | "onQuery" | "t"> & { options: Options }) {
  const chosen: { name: string; without: Partial<Query> }[] = [];
  if (inCollection && query.status !== "all") chosen.push({ name: options.status[query.status], without: { status: "all" } });
  if (query.format !== "all") chosen.push({ name: options.format[query.format], without: { format: "all" } });
  if (query.language !== "all") chosen.push({ name: options.language[query.language] ?? query.language, without: { language: "all" } });
  if (query.sort === "imported" || query.sort === "progress") chosen.push({ name: options.sort[query.sort], without: { sort: "recent" } });
  return chosen.map(({ name, without }) => (
    <Button key={name} className="rounded-full" aria-label={`${t.removeFilter} ${name}`} onClick={() => onQuery(without)}>
      {name}
      <XIcon />
    </Button>
  ));
}

function Options({ menu, afterClose, query, onQuery, view, onView, onExportNotes, options, t }: MenuParts & ToolbarProps & { options: Options }) {
  return (
    <>
      <SubMenu Icon={ArrowDownUpIcon} menu={menu} name={t.sortBy}>
        <MenuChoice menu={menu} label={t.sortBy} value={query.sort} options={options.sort} onChoose={(sort) => onQuery({ sort })} />
      </SubMenu>
      <SubMenu Icon={BookOpenCheckIcon} menu={menu} name={t.status}>
        <MenuChoice menu={menu} label={t.status} value={query.status} options={options.status} onChoose={(status) => onQuery({ status })} />
      </SubMenu>
      <SubMenu Icon={FileTextIcon} menu={menu} name={t.filterFormat}>
        <MenuChoice menu={menu} label={t.filterFormat} value={query.format} options={options.format} onChoose={(format) => onQuery({ format })} />
      </SubMenu>
      <SubMenu Icon={LanguagesIcon} menu={menu} name={t.filterLanguage}>
        <MenuChoice menu={menu} label={t.filterLanguage} value={query.language} options={options.language} onChoose={(language) => onQuery({ language })} />
      </SubMenu>
      <MenuSeparator menu={menu} />
      <SubMenu Icon={LayoutGridIcon} menu={menu} name={t.layout}>
        <MenuChoice menu={menu} label={t.layout} value={view.layout} options={options.layout} onChoose={(layout) => onView({ layout })} />
      </SubMenu>
      {view.layout === "grid" && (
        <SubMenu Icon={ImageIcon} menu={menu} name={t.coverSize}>
          <MenuChoice menu={menu} label={t.coverSize} value={view.coverSize} options={options.coverSize} onChoose={(coverSize) => onView({ coverSize })} />
        </SubMenu>
      )}
      <MenuSeparator menu={menu} />
      <MenuItem Icon={UploadIcon} menu={menu} onSelect={() => afterClose(onExportNotes)}>
        {t.exportNotes}…
      </MenuItem>
    </>
  );
}
