import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** A titled group of the sidebar. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-1 px-2.5 text-xs font-medium text-muted-foreground">{title}</h2>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  );
}

/** One line of the sidebar, for buttons on and off. */
export const NAV_LINE = "flex min-h-8.5 w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 text-left text-sm";

interface NavButtonProps {
  Icon: LucideIcon;
  current: boolean;
  onClick: () => void;
  children: ReactNode;
}

export function NavButton({ Icon, current, onClick, children }: NavButtonProps) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={`${NAV_LINE} cursor-pointer transition-colors ${current ? "relative bg-accent font-medium text-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.75 before:rounded-full before:bg-brand" : "hover:bg-accent/60"}`}
    >
      <Icon />
      {children}
    </button>
  );
}
