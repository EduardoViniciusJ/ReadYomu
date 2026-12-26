import { SearchIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { GENERAL_KEYS } from "../keys";
import { groupsFor, type Item, type Mode, type Sources } from "./items";
import { Modal, type ModalHandle } from "./Modal";

interface CommandPaletteProps {
  sources: Sources;
  /** Why something could not be done; the palette stays open. */
  error: MessageKey | null;
  onClose: () => void;
}

const PLACEHOLDER: Record<Mode, keyof Messages> = {
  all: "palettePlaceholder",
  books: "paletteBooksPlaceholder",
  chapters: "paletteChaptersPlaceholder",
};

/** Search and run a command with the keyboard: arrows, Home, End, Enter and Esc. */
export function CommandPalette({ sources, error, onClose }: CommandPaletteProps) {
  const [failed, setFailed] = useState<MessageKey | null>(null);
  const waiting = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const { t } = sources;
  const [mode, setMode] = useState<Mode>("all");
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const modal = useRef<ModalHandle>(null);
  const id = useId();
  const groups = groupsFor(mode, typed, sources);
  const items = groups.flatMap((group) => group.items);
  const current = Math.min(active, items.length - 1);
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    document.getElementById(optionId(current))?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const show = (next: Mode) => {
    setMode(next);
    setTyped("");
    setActive(0);
  };
  const run = ({ action }: Item) => {
    if (typeof action === "string") return show(action);
    // Closed first: the command may move the focus.
    const finish = (then: () => void) => {
      modal.current?.close();
      then();
    };
    if (typeof action === "function") return finish(action);
    if (waiting.current) return;
    waiting.current = true;
    setFailed(null);
    action.wait().then(
      // Closed with Esc in the meantime: the user gave up.
      ({ done, cancel }) => (gone.current ? cancel() : finish(done)),
      (reason: unknown) => {
        waiting.current = false;
        setFailed(errorKey(reason));
      },
    );
  };

  const move: Record<string, () => void> = {
    ArrowDown: () => setActive((current + 1) % items.length),
    ArrowUp: () => setActive((current - 1 + items.length) % items.length),
    Home: () => setActive(0),
    End: () => setActive(items.length - 1),
  };
  const keyDown = (event: KeyboardEvent) => {
    // Enter and the arrows of an input method stay with it.
    if (event.nativeEvent.isComposing) return;
    const item = items[current];
    if (event.key === "Enter" && item) run(item);
    else if (event.key === "Backspace" && !typed && mode !== "all") show("all");
    else if (move[event.key] && items.length > 0) move[event.key]?.();
    else return;
    event.preventDefault();
  };

  let index = 0;
  return (
    <Modal ref={modal} label={t.paletteTitle} toggle={GENERAL_KEYS.palette} onClose={onClose} onKeyDown={keyDown} className="h-[28rem] max-w-xl">
      <label data-slot="input-group" className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 text-muted-foreground">
        <SearchIcon />
        <input
          type="text"
          data-autofocus
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          role="combobox"
          aria-label={t.paletteTitle}
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={items.length > 0 ? optionId(current) : undefined}
          className="min-w-0 flex-1 bg-transparent text-foreground outline-hidden"
          placeholder={t[PLACEHOLDER[mode]]}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setActive(0);
          }}
        />
      </label>
      {(failed ?? error) && (
        <p role="alert" className="px-4 pt-2 text-sm text-destructive">
          {t[(failed ?? error) as MessageKey]}
        </p>
      )}
      <div id={`${id}-list`} role="listbox" aria-label={t.paletteTitle} className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.map((group, groupIndex) => (
          <div key={group.title} role="group" aria-labelledby={`${id}-group-${groupIndex}`}>
            <div id={`${id}-group-${groupIndex}`} role="presentation" className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {group.title}
            </div>
            {group.items.map((item) => {
              const at = index++;
              return (
                <div
                  key={item.id}
                  id={optionId(at)}
                  role="option"
                  aria-selected={at === current}
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
                  onMouseMove={() => setActive(at)}
                  // Keeps the focus in the search field.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => run(item)}
                >
                  <item.icon />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="shrink-0 truncate text-xs text-muted-foreground tabular-nums">{item.hint}</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {items.length === 0 && (
        <p role="status" className="absolute inset-x-0 top-24 text-center text-sm text-muted-foreground">
          {t.paletteEmpty}
        </p>
      )}
    </Modal>
  );
}
