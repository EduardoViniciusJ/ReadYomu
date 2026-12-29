import { PencilIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { IconButton } from "../../components/ui/icon-button";
import { Input } from "../../components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import type { HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import { useColorNames } from "./ColorNames";
import { COLORS } from "./colors";
import type { ColorDrafts } from "./useColorDrafts";

/** The same limit as Rust's. */
const MAX_NAME = 30;

/** A field for the name of each color. Leaving a field saves it; an empty one takes the name away. */
export function ColorNamesForm({ t }: { t: Messages }) {
  const { saveAll } = useColorNames(t);
  // A form that closes with the cursor in a field: it never loses the focus.
  useEffect(() => () => void saveAll(), [saveAll]);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t.colorNamesHint}</p>
      {COLORS.map(({ color, name }) => (
        <NameField key={color} color={color} label={t[name]} t={t} />
      ))}
    </div>
  );
}

function NameField({ color, label, t }: { color: HighlightColor; label: string; t: Messages }) {
  const { names, drafts, type, save } = useColorNames(t);
  const draft = drafts[color];
  const error = draft?.error;
  const errorId = useId();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2">
        <span aria-hidden="true" className="swatch size-5 shrink-0" data-color={color} />
        <span className="w-16 shrink-0">{label}</span>
        <Input
          className="flex-1"
          value={draft?.text ?? names[color] ?? ""}
          maxLength={MAX_NAME}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => type(color, event.target.value)}
          onBlur={() => void save(color)}
          onKeyDown={(event) => event.key === "Enter" && void save(color)}
        />
      </label>
      {error && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {t[error]}
        </p>
      )}
    </div>
  );
}

/** The names that were not saved, to know whether the user already saw them. */
const refused = (drafts: ColorDrafts) => COLORS.filter(({ color }) => drafts[color]?.error).map(({ color }) => `${color}:${drafts[color]?.text}`).join("\n");

/** The pencil beside the filter: the same form, without leaving the book. */
export function NameColors({ t }: { t: Messages }) {
  const { drafts, saveAll } = useColorNames(t);
  const [open, setOpen] = useState(false);
  const seen = useRef("");
  const change = async (next: boolean) => {
    if (next) {
      seen.current = refused(drafts);
      return setOpen(true);
    }
    // A name not saved keeps it open once, to show why; closing again gives up for now.
    const left = refused(await saveAll());
    if (!left || left === seen.current) setOpen(false);
    seen.current = left;
  };
  const failed = COLORS.find(({ color }) => drafts[color]?.error);
  const error = failed && drafts[failed.color]?.error;
  return (
    <>
      <Popover open={open} onOpenChange={(next) => void change(next)}>
        <PopoverTrigger asChild>
          <IconButton size="icon-xs" aria-label={t.nameColors}>
            <PencilIcon />
          </IconButton>
        </PopoverTrigger>
        <PopoverContent aria-label={t.nameColors} align="end" sideOffset={4} collisionPadding={8} className="w-72">
          <ColorNamesForm t={t} />
        </PopoverContent>
      </Popover>
      {!open && failed && error && (
        <p role="alert" className="basis-full text-xs text-destructive">
          {`${t[failed.name]}: ${t[error]}`}
        </p>
      )}
    </>
  );
}
