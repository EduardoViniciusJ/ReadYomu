import { type ReactNode, useId } from "react";
import type { MessageKey, Messages } from "../../i18n";
import { MinusIcon, PlusIcon } from "../../library/icons";

/** Settings that go together, with their name above. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="px-1 text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      <div className="divide-y divide-border rounded-lg border border-border bg-background">{children}</div>
    </section>
  );
}

export interface Card<T> {
  value: T;
  name: MessageKey;
  icon?: ReactNode;
}

interface CardsProps<T> {
  title: string;
  cards: Card<T>[];
  chosen: T;
  onChoose: (value: T) => void;
  t: Messages;
}

/** One choice of a few, each in a card with a drawing. */
export function Cards<T extends string | number>({ title, cards, chosen, onChoose, t }: CardsProps<T>) {
  const name = useId();
  return (
    <div className="flex flex-col gap-2.5 p-3">
      <h4 id={`${name}title`} className="font-medium">
        {title}
      </h4>
      <div role="radiogroup" aria-labelledby={`${name}title`} className="grid auto-cols-fr grid-flow-col gap-2">
        {cards.map((card) => (
          <label
            key={card.value}
            className="relative flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-input bg-background px-1 py-2.5 text-center text-xs transition-colors hover:bg-accent/60 has-checked:border-primary has-checked:bg-accent has-checked:font-medium has-checked:text-accent-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring"
          >
            <input type="radio" name={name} className="sr-only" checked={card.value === chosen} onChange={() => onChoose(card.value)} />
            {card.icon}
            {t[card.name]}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Any value Rust accepts can be saved; the card closest to it shows as chosen. */
export function closest(cards: Card<number>[], value: number): number {
  return cards.reduce((best, card) => (Math.abs(card.value - value) < Math.abs(best - value) ? card.value : best), cards[0]?.value ?? value);
}

interface StepsProps {
  title: string;
  value: number;
  least: number;
  most: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  t: Messages;
}

/** A number, by dragging or one step at a time. */
export function Steps({ title, value, least, most, step, unit, onChange, t }: StepsProps) {
  const id = useId();
  const to = (next: number) => onChange(Math.min(Math.max(next, least), most));
  const shown = `${value}${unit}`;
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="font-medium">
          {title}
        </label>
        <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
          {shown}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={`${t.less}: ${title}`} disabled={value <= least} onClick={() => to(value - step)}>
          <MinusIcon />
        </button>
        <input
          id={id}
          type="range"
          className="range range-primary range-xs min-w-0 flex-1"
          min={least}
          max={most}
          step={step}
          value={value}
          aria-valuetext={shown}
          onChange={(event) => to(Number(event.target.value))}
        />
        <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={`${t.more}: ${title}`} disabled={value >= most} onClick={() => to(value + step)}>
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

interface SwitchProps {
  title: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

export function Switch({ title, hint, on, onChange }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {title}
        </label>
        {hint && (
          <p id={`${id}hint`} className="mt-0.5 text-xs text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="toggle toggle-primary toggle-sm shrink-0"
        aria-describedby={hint ? `${id}hint` : undefined}
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}
