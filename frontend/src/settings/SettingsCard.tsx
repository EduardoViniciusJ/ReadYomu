import type { ReactNode } from "react";
import { Group } from "../reader/settings/parts";

/** A group of the settings screen. One row each: its name on the left, its control on the right. */
export function SettingsCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Group title={title} level={2} className="text-sm *:px-3">
      {children}
    </Group>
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
