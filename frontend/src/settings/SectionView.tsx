import { RotateCcwIcon, Undo2Icon } from "lucide-react";
import { Fragment } from "react";
import { Button } from "../components/ui/button";
import type { PreferencesSection } from "../contracts";
import { matches } from "./search";
import type { Section, SectionProps } from "./types";

interface SectionViewProps extends SectionProps {
  section: Section;
  /** While searching, only the groups that match, of any section. */
  query: string;
  onRestore: (section: PreferencesSection) => void;
  /** Grows after a restore and an undo. */
  epoch: number;
  /** Present right after a restore. */
  undo: (() => Promise<void>) | null;
}

export function SectionView({ section, query, onRestore, undo, epoch, ...props }: SectionViewProps) {
  const { t } = props;
  const { restore } = section;
  // The key starts the controls again from what Rust has; the row above them stays, with the focus.
  const groups = <Groups key={epoch} section={section} query={query} {...props} />;
  if (query) return groups;
  return (
    <>
      {/* The same row in every section, so the button never moves and the groups start at the same height. */}
      <div className="flex min-h-9 flex-wrap items-center justify-end gap-3 text-sm">
        {restore && (
          <>
            {/* Always in the page, so that screen readers hear what appears in it. */}
            <p role="status">{undo && t.defaultRestored}</p>
            {undo && (
              <Button variant="outline" onClick={() => void undo()}>
                <Undo2Icon />
                {t.undo}
              </Button>
            )}
            <Button variant="ghost" onClick={() => onRestore(restore)}>
              <RotateCcwIcon />
              {t.restoreDefault}
            </Button>
          </>
        )}
      </div>
      {groups}
    </>
  );
}

function Groups({ section, query, ...props }: SectionProps & Pick<SectionViewProps, "section" | "query">) {
  const groups = section.useGroups(props);
  const shown = query ? groups.filter(({ words }) => matches(query, [section.title, ...words], props.t)) : groups;
  return shown.map(({ id, content }) => <Fragment key={id}>{content}</Fragment>);
}
