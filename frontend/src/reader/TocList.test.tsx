import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "../i18n";
import { TocList } from "./TocList";
import type { TocItem } from "./types";

const toc: TocItem[] = [
  { label: "One", href: "one", start: 0 },
  { label: "Two", href: "two", start: 0.25, page: "9", subitems: [{ label: "Part A", href: "two#a", start: 0.5 }] },
  { label: "Three", href: "three", start: 0.75 },
  { label: "Nowhere", href: "" },
];

function show(progress: number, bookSeconds: number | null) {
  const onGoTo = vi.fn();
  render(<TocList items={toc} currentHref="two" onGoTo={onGoTo} progress={progress} bookSeconds={bookSeconds} t={messages("pt-BR")} />);
  return { onGoTo };
}

/** What is written under an entry. */
const state = (name: RegExp) => {
  const id = screen.getByRole("button", { name }).getAttribute("aria-describedby");
  return id ? document.getElementById(id)?.textContent : null;
};

afterEach(cleanup);

describe("table of contents", () => {
  it("shows what was read of each entry and the time left in it", () => {
    show(0.5, 3600);

    expect(state(/^One/)).toBe("Lido");
    expect(state(/^Two/)).toBe("50% · Faltam cerca de 15 min");
    expect(state(/^Part A/)).toBe("0% · Faltam cerca de 15 min");
    expect(state(/^Three/)).toBe("0% · Faltam cerca de 15 min");
    expect(state(/^Nowhere/)).toBeNull();
  });

  it("shows only what was read without enough reading to tell the time", () => {
    show(0.5, null);

    expect(state(/^One/)).toBe("Lido");
    expect(state(/^Two/)).toBe("50%");
  });

  it("shows nothing while the book has no place", () => {
    show(Number.NaN, 3600);

    expect(state(/^One/)).toBeNull();
    expect(document.querySelector("progress")).toBeNull();
  });

  it("never says less than a minute, like the footer", () => {
    show(0.2499, 3600);

    expect(state(/^One/)).toBe("100% · Faltam cerca de 1 min");
  });

  it("still goes to the entry, named by its title and page", () => {
    const { onGoTo } = show(0.5, 3600);

    fireEvent.click(screen.getByRole("button", { name: /^Two.*página 9/i }));

    expect(onGoTo).toHaveBeenCalledWith("two");
  });
});
