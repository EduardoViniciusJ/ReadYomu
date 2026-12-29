import { Button } from "../../components/ui/button";
import type { HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import { useColorNames } from "./ColorNames";
import { COLORS } from "./colors";

interface ColorFilterProps {
  /** Null: every color. */
  color: HighlightColor | null;
  onPick: (color: HighlightColor | null) => void;
  t: Messages;
}

/** "All" and the five colors. A color the user named shows its name too. */
export function ColorFilter({ color, onPick, t }: ColorFilterProps) {
  const { names, nameOf } = useColorNames(t);
  return (
    <div role="group" aria-label={t.filterByColor} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <Button variant="ghost" size="xs" chosen={color === null} aria-pressed={color === null} onClick={() => onPick(null)}>
        {t.allColors}
      </Button>
      {COLORS.map(({ color: each }) => {
        const shared = { "aria-label": nameOf(each), title: nameOf(each), "aria-pressed": color === each, onClick: () => onPick(each) };
        if (!names[each]) return <button key={each} type="button" className="swatch" data-color={each} {...shared} />;
        return (
          <Button key={each} variant="ghost" size="xs" chosen={color === each} className="max-w-full" {...shared}>
            <span aria-hidden="true" className="swatch size-4 shrink-0" data-color={each} />
            <span className="max-w-32 truncate">{names[each]}</span>
          </Button>
        );
      })}
    </div>
  );
}
