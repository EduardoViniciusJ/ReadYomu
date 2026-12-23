import type { ReactNode } from "react";

/** A titled group of the sidebar. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-1.5 px-3 text-sm font-medium">{title}</h2>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  );
}

export function NavButton({ current, onClick, children }: { current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={`flex min-h-9 w-full min-w-0 cursor-pointer items-center justify-between rounded-field px-3 text-sm transition-colors ${
        current ? "bg-selected font-medium text-selected-text" : "text-muted hover:bg-selected/60 hover:text-base-content"
      }`}
    >
      {children}
    </button>
  );
}
