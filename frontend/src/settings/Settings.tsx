import { SearchIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Input } from "../components/ui/input";
import type { MessageKey } from "../i18n";
import { SectionView } from "./SectionView";
import { ABOUT } from "./sections/about";
import { AI } from "./sections/ai";
import { APPEARANCE } from "./sections/appearance";
import { DATA } from "./sections/data";
import { GENERAL } from "./sections/general";
import { READING } from "./sections/reading";
import { TRANSLATION } from "./sections/translation";
import { VOICE } from "./sections/voice";
import type { Section, SectionProps } from "./types";
import { useRestore } from "./useRestore";

const SECTIONS: Section[] = [GENERAL, APPEARANCE, READING, VOICE, TRANSLATION, AI, DATA, ABOUT];

const NAV_ITEM =
  "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 text-sm transition-colors " +
  "hover:bg-accent/60 aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground";

interface SettingsProps extends SectionProps {
  /** Error from outside this screen. */
  error: MessageKey | null;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
  /** The section to open; the first one without it. */
  startIn?: string;
}

/** The choices of the app: the sections on the left, the search on top. */
export function Settings({ error, menu, startIn, ...props }: SettingsProps) {
  const { t } = props;
  const [current, setCurrent] = useState(startIn ?? SECTIONS[0]?.id);
  const [typed, setTyped] = useState("");
  const { epoch, restore, offer, forget } = useRestore(props);
  const query = typed.trim();
  // Every section is mounted only while it may show something.
  const shown = SECTIONS.filter(({ id }) => query || id === current);
  const open = (id: string) => {
    setCurrent(id);
    setTyped("");
    forget();
  };

  // `relative` keeps what is placed absolutely (hidden texts) from scrolling the whole page.
  return (
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-6 pb-8">
      <div className="flex flex-wrap items-center gap-3">
        {menu}
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">{t.settings}</h1>
        <label className="relative flex w-72 max-w-full items-center">
          <SearchIcon className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
          <Input
            type="search"
            className="w-full pl-9"
            aria-label={t.searchSettings}
            placeholder={t.searchSettings}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {t[error]}
        </p>
      )}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav aria-label={t.settingsSections} className="shrink-0 lg:sticky lg:top-0 lg:w-44">
          <ul className="flex flex-wrap gap-1 lg:flex-col">
            {SECTIONS.map(({ id, title, Icon }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={!query && id === current ? "page" : undefined}
                  className={NAV_ITEM}
                  onClick={() => open(id)}
                >
                  <Icon className="size-4" />
                  {t[title]}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex w-full max-w-2xl min-w-0 flex-col gap-4">
          {shown.map((section) => (
            <SectionView
              key={section.id}
              {...props}
              epoch={epoch}
              section={section}
              query={query}
              onRestore={(name) => void restore(name)}
              undo={section.restore ? offer(section.restore) : null}
            />
          ))}
          {/* Shows only when no section rendered anything above it. */}
          {query && (
            <p role="status" className="hidden text-muted-foreground only:block">
              {t.noSettingsFound}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
