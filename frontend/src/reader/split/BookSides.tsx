import { XIcon } from "lucide-react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { BoardEdge } from "../../canvas/BoardEdge";
import { MIN_BOOK } from "../../canvas/boardWidth";
import { IconButton } from "../../components/ui/icon-button";
import type { Messages } from "../../i18n";
import type { BookSide, SideId } from "./useBookSide";
import type { Split } from "./useSplit";

interface BookSidesProps {
  split: Split;
  /** What a side has inside: the book and what is over it. */
  draw: (side: BookSide) => ReactNode;
  onClose: () => void;
  t: Messages;
}

const nameOf = (id: SideId, t: Messages) => (id === "first" ? t.sideReading : t.sideLookup);

/** One or two sides of the book. The first one is the same element in every case, so it never opens again. */
export function BookSides({ split, draw, onClose, t }: BookSidesProps) {
  const { open, narrow, sides, active, activate } = split;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {narrow && <SideSwitch split={split} onClose={onClose} t={t} />}
      <div className="relative flex min-h-0 flex-1">
        {sides.map((side) => {
          const isActive = side.id === active.id;
          const isHidden = narrow && !isActive;
          // By hand: a click, the focus or the wheel. What happens in the frame of an EPUB comes from its view.
          const used = () => activate(side.id);
          // The side buttons of the mouse go back and forward where it is: the frame of a book passes them on.
          const byButton = (event: MouseEvent) => event.button >= 3 && used();
          return (
            <section
              key={side.id}
              aria-label={open ? nameOf(side.id, t) : undefined}
              data-side={side.id}
              data-active={isActive}
              // With room for one, the other keeps its width and its page under it.
              inert={isHidden}
              className={`flex min-w-0 flex-col ${narrow ? "absolute inset-0" : "relative"} ${isHidden ? "invisible" : ""} ${side.id === "first" || narrow ? "flex-1" : "shrink-0 border-l border-border"}`}
              style={widthOf(split, side.id)}
              onPointerDownCapture={used}
              onMouseDownCapture={byButton}
              onMouseUpCapture={byButton}
              onFocusCapture={used}
              onWheelCapture={used}
            >
              {open && !narrow && <SideHead id={side.id} isActive={isActive} onClose={side.id === "second" ? onClose : null} t={t} />}
              <div className="relative flex min-h-0 flex-1 flex-col">{draw(side)}</div>
              {side.id === "second" && !narrow && (
                <BoardEdge width={split.width} space={split.space} min={MIN_BOOK} label={t.resizeSide} onWidth={split.setWidth} t={t} />
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

const widthOf = ({ narrow, width }: Split, id: SideId): CSSProperties | undefined => (id === "second" && !narrow ? { width } : undefined);

const HEAD = "flex h-8 shrink-0 items-center gap-1 border-t-2 border-b border-b-border bg-background pl-3 text-xs";

/** The name of a side, with the line of the active one. */
function SideHead({ id, isActive, onClose, t }: { id: SideId; isActive: boolean; onClose: (() => void) | null; t: Messages }) {
  return (
    <div className={`${HEAD} ${isActive ? "border-t-primary font-medium" : "border-t-transparent text-muted-foreground"}`}>
      <span className="min-w-0 flex-1 truncate">{nameOf(id, t)}</span>
      {onClose && <CloseSide onClose={onClose} t={t} />}
    </div>
  );
}

/** With room for one side: which one shows. */
function SideSwitch({ split, onClose, t }: { split: Split; onClose: () => void; t: Messages }) {
  return (
    <div role="group" aria-label={t.splitScreen} className={`${HEAD} border-t-primary`}>
      {split.sides.map(({ id }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === split.active.id}
          className="h-full px-2 text-muted-foreground aria-pressed:font-medium aria-pressed:text-foreground"
          onClick={() => id !== split.active.id && split.toggle()}
        >
          {nameOf(id, t)}
        </button>
      ))}
      <span className="flex-1" />
      <CloseSide onClose={onClose} t={t} />
    </div>
  );
}

function CloseSide({ onClose, t }: { onClose: () => void; t: Messages }) {
  return (
    <IconButton aria-label={t.closeSide} className="size-7" onClick={onClose}>
      <XIcon className="size-4" />
    </IconButton>
  );
}

/** Where the view of each side puts its own tools: only those of the active one show. */
export function SideToolbars({ split }: { split: Split }) {
  return split.sides.map((side) => <div key={side.id} ref={side.setToolbar} hidden={side.id !== split.active.id} />);
}
