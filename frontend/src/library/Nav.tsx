import type { ReactNode } from "react";

/** A titled group of the sidebar. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h2 className="mb-1 px-3 text-[0.6875rem] font-medium tracking-widest text-muted uppercase">{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

export function NavButton({ current, onClick, children }: { current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className={`flex min-h-9 w-full min-w-0 cursor-pointer items-center justify-between rounded-field px-3 text-sm ${
        current ? "bg-primary text-primary-content" : "hover:bg-base-content/10"
      }`}
    >
      {children}
    </button>
  );
}
