import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface SettingsCardProps {
  id: string;
  Icon: LucideIcon;
  title: string;
  /** One row each: its name on the left, its control on the right. */
  children: ReactNode;
}

export function SettingsCard({ id, Icon, title, children }: SettingsCardProps) {
  return (
    <section aria-labelledby={id} className="divide-y divide-border rounded-lg border border-border text-sm *:px-4">
      <h2 id={id} className="flex items-center gap-3 py-3 font-semibold">
        <span className="grid size-7 place-items-center rounded-md bg-accent">
          <Icon />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

interface SettingsRowProps {
  name: ReactNode;
  hint?: string;
  children?: ReactNode;
}

export function SettingsRow({ name, hint, children }: SettingsRowProps) {
  return (
    <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <div className="min-w-0 flex-1">
        <p>{name}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
