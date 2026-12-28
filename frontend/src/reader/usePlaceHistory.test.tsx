import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookSummary } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { protectPage } from "./epub/protect";
import { Reader } from "./Reader";
import type { BookPlace, BookViewControls, BookViewProps, StartAt } from "./types";

const t = messages("en");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: null };
type Place = { segment: number; offset: number; cfi: string; x?: number };
const at = (segment: number, offset = 0): Place => ({ segment, offset, cfi: `cfi-${segment}-${offset}` });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A book that really moves. `slow` holds the arrival until `arrive()`. */
function open({ slow = false, startAt = null as StartAt | null } = {}) {
  let props: BookViewProps | null = null;
  let here: Place = at(1, 437);
  let coming: Place | null = null;
  const tell = () => props?.onLocation({ progress: 0, chapter: null, tocHref: null, page: { current: "1", last: "50", approximate: false }, visible: { start: here, end: here } });
  const arrive = () => {
    if (coming) here = coming;
    coming = null;
    tell();
  };
  const go = (place: Place) => {
    coming = place;
    if (!slow) arrive();
  };
  const read = (place: Place) => {
    here = place;
    tell();
  };
  const controls: BookViewControls = {
    goLeft: () => read(at(here.segment, here.offset - 100)),
    goRight: () => read(at(here.segment, here.offset + 100)),
    goTo: (href) => go(at(Number(href))),
    goToPage: (typed) => {
      if (Number(typed) > 50) return false;
      go(at(Number(typed)));
      return true;
    },
    goToProgress: (progress) => go(at(progress * 100)),
    goToPlace: (place) => go(place as Place),
    place: () => ({ ...here, quote: "" }) satisfies BookPlace,
    savePosition: async () => {},
    show: ({ locator }) => go(at(locator.segment, locator.offset)),
    clearMark: () => {},
    clearSelection: () => {},
    focus: vi.fn(),
    nextHighlight: () => null,
  };
  function View(next: BookViewProps) {
    props = next;
    return null;
  }
  render(<Reader backend={sampleBackend(0)} book={book} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} startAt={startAt} engine={null} />);
  act(() => {
    props?.onReady([{ label: "Nine", href: "9" }], controls);
    tell();
  });
  return {
    controls,
    here: () => here,
    read: (place: Place) => act(() => read(place)),
    arrive: () => act(arrive),
    /** As a view does when its own page has the link. */
    follow: (href: string) =>
      act(() => {
        props?.onLeaving?.();
        controls.goTo(href);
      }),
  };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const back = () => button(t.placeBack);
const forward = () => button(t.placeForward);
const key = (name: string, more = {}, target: Element | Window = window) => fireEvent.keyDown(target, { key: name, altKey: true, ...more });

describe("back and forward", () => {
  it("goes back to the exact place of before a link, and forward again", () => {
    const { follow, here, controls } = open();
    expect([back().disabled, forward().disabled]).toEqual([true, true]);
    follow("5");
    expect(back().disabled).toBe(false);
    fireEvent.click(back());
    expect(here()).toEqual(at(1, 437));
    expect(controls.focus).toHaveBeenCalled();
    expect([back().disabled, forward().disabled]).toEqual([true, false]);
    fireEvent.click(forward());
    expect(here()).toEqual(at(5));
  });

  it("goes back to the second half of a split page, and forward to the one it left", () => {
    const { follow, here, read } = open();
    const [second, first] = [{ ...at(1, 300), x: 750 }, { ...at(5), x: 250 }];
    read(second);
    follow("5");
    read(first);
    fireEvent.click(back());
    expect(here()).toEqual(second);
    fireEvent.click(forward());
    expect(here()).toEqual(first);
  });

  it("keeps the jumps of the table of contents, and not the pages turned", () => {
    const { here } = open();
    for (let page = 0; page < 10; page++) fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(back().disabled).toBe(true);
    fireEvent.click(button(t.sidePanel));
    fireEvent.click(screen.getByRole("button", { name: /Nine/ }));
    expect(here()).toEqual(at(9));
    fireEvent.click(back());
    expect(here()).toEqual(at(1, 1437));
  });

  it("forgets a page the book does not have", () => {
    open();
    fireEvent.keyDown(window, { key: "g", ctrlKey: true });
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: t.page });
    fireEvent.change(field, { target: { value: "99" } });
    fireEvent.submit(field.form as HTMLFormElement);
    expect(screen.getByRole("alert").textContent).toBe(t.noSuchPage);
    expect(back().disabled).toBe(true);
  });

  it("answers to Alt with the arrows, which do not turn pages, one step at a time", () => {
    const { follow, here } = open();
    follow("5");
    follow("6");
    expect(key("ArrowLeft")).toBe(false);
    expect(here()).toEqual(at(5));
    key("ArrowLeft", { repeat: true });
    expect(here()).toEqual(at(5));
    key("ArrowRight");
    expect(here()).toEqual(at(6));
  });

  it("leaves Alt with the arrows to whoever is writing", () => {
    const { follow, here } = open();
    follow("5");
    const field = document.body.appendChild(document.createElement("textarea"));
    key("ArrowLeft", {}, field);
    field.remove();
    expect(here()).toEqual(at(5));
  });

  it("answers to the side buttons of the mouse, also on the page of the book", () => {
    const { follow, here } = open();
    follow("5");
    // The WebView would go back by itself.
    expect(fireEvent.mouseDown(document.body, { button: 3 })).toBe(false);
    expect(here()).toEqual(at(5));
    expect(fireEvent.mouseUp(document.body, { button: 3 })).toBe(false);
    expect(here()).toEqual(at(1, 437));
    const page = document.implementation.createHTMLDocument("page");
    protectPage(page);
    const release = (which: number) => {
      const event = new MouseEvent("mouseup", { button: which, bubbles: true, cancelable: true });
      act(() => void page.body.dispatchEvent(event));
      return !event.defaultPrevented;
    };
    expect(release(4)).toBe(false);
    expect(here()).toEqual(at(5));
    expect(release(0)).toBe(true);
  });

  it("goes two steps on two quick clicks", () => {
    const { follow, here, arrive } = open({ slow: true });
    follow("5");
    arrive();
    follow("6");
    arrive();
    fireEvent.click(back());
    fireEvent.click(back());
    arrive();
    expect(here()).toEqual(at(1, 437));
  });

  it("offers nothing after a jump to the same place, which tells nothing", () => {
    open({ slow: true });
    fireEvent.click(button(t.sidePanel));
    fireEvent.click(screen.getByRole("button", { name: /Nine/ }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(back().disabled).toBe(true);
  });

  it("goes back to where the reading stopped, when a search in the library opened the book", () => {
    const hit = { locator: { segment: 7, offset: 30 }, snippet: { before: "", match: "salt", after: "" } };
    const { here } = open({ startAt: { hit, occurrence: 0 } });
    expect(here()).toEqual(at(7, 30));
    fireEvent.click(back());
    expect(here()).toEqual(at(1, 437));
  });
});
