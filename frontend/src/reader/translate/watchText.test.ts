import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlacedText } from "./textAt";
import { REST_MS, type TextWatcher, watchText } from "./watchText";

const HTML = '<p id="text">One road.</p><p id="other">Two roads.</p><a id="link" href="#x">three</a><div id="blank"></div>';

let doc: Document;
let stop = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  doc = new DOMParser().parseFromString(`<body>${HTML}</body>`, "text/html");
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

/** The balloon, and a layout where the text under the mouse is all of the element it is on. */
function open({ isOn = true, paragraphs = true, isWhole = (): boolean => true } = {}) {
  const told: string[] = [];
  const watcher: TextWatcher = {
    isOn: () => isOn,
    isWhole,
    rest: ({ sentences }) => void told.push(sentences.join("|")),
    out: () => void told.push("out"),
    stay: () => void told.push("stay"),
    close: () => void told.push("close"),
  };
  let under: Element | null = null;
  const find = (_doc: Document, _point: unknown, paragraph: boolean): PlacedText | null => {
    const text = under?.textContent;
    if (!under || !text) return null;
    const range = doc.createRange();
    range.selectNodeContents(under);
    const box = under.id === "text" ? new DOMRect(0, 0, 100, 20) : new DOMRect(0, 40, 100, 20);
    range.getClientRects = () => [box] as unknown as DOMRectList;
    // The word is the start of the line.
    const spot = range.cloneRange();
    spot.getClientRects = () => [new DOMRect(box.x, box.y, 30, 20)] as unknown as DOMRectList;
    return { sentences: [paragraph ? `all of ${text}` : text], word: null, range, spot, rect: box, place: () => null };
  };
  const watch = watchText({ watcher: () => watcher, find, paragraphs });
  watch.add(doc);
  stop = watch.stop;
  const on = (id: string, name: string, init: MouseEventInit = {}) => {
    under = doc.getElementById(id);
    under?.dispatchEvent(new MouseEvent(name, { bubbles: true, ...init }));
  };
  return {
    told,
    on,
    move: (id: string, init: MouseEventInit = {}) => on(id, "pointermove", { clientX: 5, clientY: id === "text" ? 5 : 45, ...init }),
    /** As the page passes them on to the app. */
    key: (key: string, init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, ...init })),
  };
}

const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe("watchText", () => {
  it("tells the text only after the mouse rests on it", () => {
    const { told, move } = open();
    move("text");
    wait(REST_MS - 1);
    expect(told).toEqual([]);
    move("text", { clientX: 6 });
    wait(REST_MS - 1);
    expect(told).toEqual([]);
    wait(1);
    expect(told).toEqual(["One road."]);
    wait(REST_MS * 3);
    expect(told).toEqual(["One road."]);
  });

  it("follows the mouse out of the word when the balloon has only that", () => {
    for (const isWhole of [true, false]) {
      const { told, move } = open({ isWhole: () => isWhole });
      move("text");
      wait(REST_MS);
      move("text", { clientX: 29 });
      expect(told).toEqual(["One road."]);
      // Still in the sentence.
      move("text", { clientX: 60 });
      expect(told).toEqual(isWhole ? ["One road."] : ["One road.", "out"]);
      move("text", { clientX: 10 });
      expect(told).toEqual(isWhole ? ["One road."] : ["One road.", "out", "stay"]);
      stop();
    }
  });

  it("opens on another word after Escape took the first one away", () => {
    let whole = false;
    const { told, move, key } = open({ isWhole: () => whole });
    move("text");
    wait(REST_MS);
    key("Escape", { ctrlKey: false });
    // With no balloon there is no word either.
    whole = true;
    move("text", { clientX: 60 });
    wait(REST_MS);
    expect(told.filter((one) => one === "One road.")).toHaveLength(2);
  });

  it("rests for 300 milliseconds", () => expect(REST_MS).toBe(300));

  it("tells nothing on a link, with a button down, with text selected or turned off", () => {
    const { told, move } = open();
    move("link");
    wait(REST_MS);
    move("text", { buttons: 1 });
    wait(REST_MS);
    const selected = { isCollapsed: false, anchorNode: doc.getElementById("other") } as unknown as Selection;
    const selection = vi.spyOn(doc, "getSelection").mockReturnValue(selected);
    move("text");
    wait(REST_MS);
    selection.mockRestore();
    move("blank");
    wait(REST_MS);
    expect(told).toEqual([]);
    stop();
    const off = open({ isOn: false });
    off.move("text");
    wait(REST_MS);
    off.key("Control");
    wait(REST_MS);
    expect(off.told).toEqual([]);
  });

  it("closes with a press, the wheel or a key, and forgets what it waited for", () => {
    for (const act of [
      ({ on }: ReturnType<typeof open>) => on("text", "mousedown"),
      ({ on }: ReturnType<typeof open>) => on("text", "wheel"),
      ({ key }: ReturnType<typeof open>) => key("ArrowRight", { ctrlKey: false }),
    ]) {
      const page = open();
      page.move("text");
      wait(REST_MS);
      page.move("text", { clientX: 9 });
      act(page);
      wait(REST_MS * 2);
      expect(page.told.at(-1)).toBe("close");
      expect(page.told.filter((told) => told === "One road.")).toHaveLength(1);
      stop();
    }
  });

  it("leaves Escape to the balloon, and then waits for the mouse to leave the sentence", () => {
    const { told, move, key } = open();
    move("text");
    wait(REST_MS);
    // Closing it here, the reader would take the same key for something else.
    key("Escape", { ctrlKey: false });
    move("text", { clientX: 9 });
    wait(REST_MS);
    expect(told).toEqual(["One road."]);
    move("other");
    move("text");
    wait(REST_MS);
    expect(told).toEqual(["One road.", "out", "stay", "One road."]);
  });

  it("translates the sentence again after Escape over the balloon", () => {
    const { told, move, on, key } = open();
    move("text");
    wait(REST_MS);
    on("text", "mouseout");
    key("Escape", { ctrlKey: false });
    move("text");
    wait(REST_MS);
    expect(told).toEqual(["One road.", "out", "One road."]);
  });

  it("closes what a button opened when the page moves", () => {
    const { told, on, key } = open({ isOn: false });
    on("text", "wheel");
    expect(told).toEqual(["close"]);
    key("ArrowRight", { ctrlKey: false });
    expect(told).toEqual(["close", "close"]);
  });

  it("leaves the keys of the notice alone", () => {
    const { told, move } = open();
    move("text");
    wait(REST_MS);
    const notice = document.body.appendChild(document.createElement("div"));
    notice.setAttribute("role", "alertdialog");
    notice.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    notice.remove();
    expect(told).toEqual(["One road."]);
  });

  it("says when the mouse leaves the text and when it comes back", () => {
    const { told, move, on } = open();
    move("text");
    wait(REST_MS);
    move("other");
    move("other", { clientX: 6 });
    move("text");
    expect(told).toEqual(["One road.", "out", "stay"]);
    // Out of the frame, maybe to the balloon.
    on("text", "mouseout");
    wait(REST_MS);
    expect(told).toEqual(["One road.", "out", "stay", "out"]);
  });

  it("knows that the mouse is back when the balloon only passed under it", () => {
    const { told, move, on } = open();
    move("text");
    wait(REST_MS);
    // The balloon changes size with the new translation: nothing moves the mouse.
    on("text", "mouseout");
    on("text", "mouseover", { clientX: 5, clientY: 5 });
    expect(told).toEqual(["One road.", "out", "stay"]);
  });

  it("tells another text when the mouse rests on it", () => {
    const { told, move } = open();
    move("text");
    wait(REST_MS);
    move("other");
    wait(REST_MS);
    expect(told).toEqual(["One road.", "out", "Two roads."]);
  });

  it("gives the paragraph while Ctrl is held with the mouse still", () => {
    const { told, move, key } = open();
    move("text");
    key("Control");
    // Held down, the key repeats.
    wait(200);
    key("Control", { repeat: true });
    wait(100);
    expect(told).toEqual(["all of One road."]);
  });

  it("gives no paragraph for a shortcut, the zoom, a mouse that left or one that never came", () => {
    const page = open();
    page.key("Control");
    wait(REST_MS);
    page.move("text");
    page.key("Control");
    page.key("c");
    wait(REST_MS);
    page.move("text");
    page.key("Control");
    page.on("text", "wheel", { ctrlKey: true });
    wait(REST_MS);
    page.move("text");
    page.on("text", "mouseout");
    page.key("Control");
    wait(REST_MS);
    expect(page.told.filter((told) => told.startsWith("all of"))).toEqual([]);
  });

  it("gives no paragraph where the book does not tell where one ends", () => {
    const { told, move, key } = open({ paragraphs: false });
    move("text");
    key("Control");
    wait(REST_MS);
    expect(told.filter((text) => text.startsWith("all of"))).toEqual([]);
  });

  it("ignores a finger", () => {
    const { told, on } = open();
    const touch = new MouseEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 });
    Object.defineProperty(touch, "pointerType", { value: "touch" });
    on("text", "none");
    doc.getElementById("text")?.dispatchEvent(touch);
    wait(REST_MS);
    expect(told).toEqual([]);
  });
});
