import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

/** A group of the sidebar. The first one is the library itself and needs no title. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      {title && <h2 className="mb-1 px-2.5 text-xs font-medium text-muted-foreground">{title}</h2>}
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  );
}

interface NavButtonProps {
  Icon: LucideIcon;
  current: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** One line of the sidebar. The icon of the active one is blue. */
export function NavButton({ Icon, current, onClick, children }: NavButtonProps) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "group/nav flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors",
        current ? "bg-accent font-semibold text-accent-foreground" : "hover:bg-accent/70",
      )}
    >
      <Icon className={current ? "text-active" : "text-muted-foreground group-hover/nav:text-foreground"} />
      {children}
    </button>
  );
}
