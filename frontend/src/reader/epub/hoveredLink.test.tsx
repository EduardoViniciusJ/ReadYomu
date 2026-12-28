import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "../../i18n";
import { PreviewPopover, TextPreview } from "../PreviewPopover";
import { LEAVE_DELAY_MS, PREVIEW_DELAY_MS, useHoverPreview } from "../useHoverPreview";
import { hoveredLink } from "./hoveredLink";
import type { LinkPreview } from "./preview";

const t = messages("en");
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const say = (text: string): LinkPreview => ({ paragraphs: [[{ text, italic: false, bold: false }]], image: null });

/** A page of the book, in its own document, and the balloon in the app. */
function open(load: (id: string) => Promise<LinkPreview | null> = async (id) => say(`About ${id}`)) {
  const doc = document.implementation.createHTMLDocument("page");
  doc.body.innerHTML = '<p id="text">See <a id="one" href="#1"><i id="inner">figure 1</i></a>, <a id="two" href="#2">figure 2</a>, <a id="web" href="https://example.org/">site</a></p>';
  const asked: string[] = [];
  function App() {
    const { shown, hover } = useHoverPreview<LinkPreview>();
    useStart(() =>
      hoveredLink(doc, hover, (link) => {
        if (link.id === "web") return null;
        return {
          rect: () => new DOMRect(),
          load: () => {
            asked.push(link.id);
            return load(link.id);
          },
        };
      }),
    );
    return shown && (
      <PreviewPopover rect={shown.rect} hover={hover} t={t}>
        <TextPreview {...shown.content} />
      </PreviewPopover>
    );
  }
  render(<App />);
  const send = (name: string, id: string, init: MouseEventInit = {}) => act(() => void doc.getElementById(id)?.dispatchEvent(new MouseEvent(name, { bubbles: true, ...init })));
  return {
    asked,
    on: (id: string, init?: MouseEventInit) => send("mouseover", id, init),
    press: (id: string) => send("mousedown", id),
    /** Out of the frame. */
    leave: (id: string) => send("mouseout", id),
  };
}
let started = false;
beforeEach(() => void (started = false));
function useStart(start: () => void) {
  if (!started) start();
  started = true;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const balloon = () => screen.queryByRole("dialog", { name: t.linkPreview });

describe("the preview of a link of an EPUB", () => {
  it("opens once the mouse rests on it, and closes after it leaves", async () => {
    const { on, asked } = open();
    on("inner");
    await wait(PREVIEW_DELAY_MS - 1);
    expect(asked).toEqual([]);
    await wait(1);
    expect(balloon()?.textContent).toBe("About one");
    on("text");
    await wait(LEAVE_DELAY_MS);
    expect(balloon()).toBeNull();
  });

  it("reads nothing for a mouse that only passes by, nor for a link to the web", async () => {
    const { on, asked } = open();
    on("one");
    await wait(100);
    on("text");
    await wait(1000);
    on("web");
    await wait(1000);
    on("one", { buttons: 1 });
    await wait(1000);
    expect(asked).toEqual([]);
    expect(balloon()).toBeNull();
  });

  it("stays while the mouse is on it", async () => {
    const { on, leave } = open();
    on("one");
    await wait(PREVIEW_DELAY_MS);
    leave("one");
    await wait(LEAVE_DELAY_MS - 50);
    fireEvent.mouseEnter(balloon() as HTMLElement);
    await wait(1000);
    expect(balloon()).toBeTruthy();
    fireEvent.mouseLeave(balloon() as HTMLElement);
    await wait(LEAVE_DELAY_MS);
    expect(balloon()).toBeNull();
  });

  it("changes to the next link, and drops an answer that comes late", async () => {
    let answer: (preview: LinkPreview) => void = () => {};
    const slow = new Promise<LinkPreview>((resolve) => (answer = resolve));
    const { on } = open((id) => (id === "one" ? slow : Promise.resolve(say("About two"))));
    on("one");
    await wait(PREVIEW_DELAY_MS);
    on("two");
    await wait(PREVIEW_DELAY_MS);
    expect(balloon()?.textContent).toBe("About two");
    answer(say("About one"));
    await wait(0);
    expect(balloon()?.textContent).toBe("About two");
  });

  it("closes with Esc, which does nothing else, and on a click in the book", async () => {
    const { on, press } = open();
    on("one");
    await wait(PREVIEW_DELAY_MS);
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false);
    expect(balloon()).toBeNull();
    on("two");
    await wait(PREVIEW_DELAY_MS);
    press("two");
    expect(balloon()).toBeNull();
  });

  it("opens nothing for a link with nothing to show, or that fails", async () => {
    const { on, asked } = open((id) => (id === "one" ? Promise.resolve(null) : Promise.reject(new Error("broken"))));
    for (const id of ["one", "two"]) {
      on(id);
      await wait(PREVIEW_DELAY_MS);
      expect(balloon()).toBeNull();
    }
    expect(asked).toEqual(["one", "two"]);
  });
});
