import type { LucideIcon } from "lucide-react";

interface ChoiceProps<T extends string> {
  Icon: LucideIcon;
  label: string;
  value: T;
  options: Record<T, string>;
  onChoose: (value: T) => void;
}

/** Labeled select with one text per value. */
export function Choice<T extends string>({ Icon, label, value, options, onChoose }: ChoiceProps<T>) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2.5">
        <Icon />
        {label}
      </span>
      <select className="select select-sm w-37 pl-2.5 pr-7" value={value} onChange={(event) => onChoose(event.target.value as T)}>
        {Object.entries<string>(options).map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
