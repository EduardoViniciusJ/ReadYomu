import type { LucideIcon } from "lucide-react";
import { NativeSelect } from "./components/ui/native-select";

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
    <label className="flex items-center justify-between gap-2 py-1 in-[main]:py-2.5">
      <span className="flex items-center gap-2.5">
        <Icon />
        {label}
      </span>
      <NativeSelect className="w-34 shrink-0 in-[main]:w-48" value={value} onChange={(event) => onChoose(event.target.value as T)}>
        {Object.entries<string>(options).map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
