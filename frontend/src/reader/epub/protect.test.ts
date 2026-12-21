import { describe, expect, it, vi } from "vitest";
import { protectPage } from "./protect";

function page(body: string) {
  const doc = document.implementation.createHTMLDocument("page");
  doc.body.innerHTML = body;
  protectPage(doc);
  return { doc };
}

const click = (el: Element, type = "click") => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: type === "auxclick" ? 1 : 0 });
  el.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("protectPage", () => {
  it("applies the styles the cleaning moved aside", () => {
    const { doc } = page(`<p data-ry-style="color: red; text-align: center">x</p>`);
    const p = doc.querySelector("p") as HTMLElement;
    expect(p.style.color).toBe("red");
    expect(p.style.textAlign).toBe("center");
  });

  it("stops links foliate does not handle from navigating the page", () => {
    const { doc } = page(
      `<svg xmlns="http://www.w3.org/2000/svg"><a id="svg"><text>t</text></a></svg><a id="disarmed">x</a><map><area id="area" href="x.html"/></map>`,
    );
    for (const selector of ["#svg text", "#disarmed", "#area"]) expect(click(doc.querySelector(selector) as Element)).toBe(true);
  });

  it("leaves a[href] to foliate, but stops the middle click on any link", () => {
    const { doc } = page(`<a href="two.xhtml">x</a>`);
    const link = doc.querySelector("a") as Element;
    expect(click(link)).toBe(false);
    expect(click(link, "auxclick")).toBe(true);
  });

  it("passes the keys on to the app, which says if it used them", () => {
    const { doc } = page("<p>x</p>");
    const heard = vi.fn((event: KeyboardEvent) => event.key === "f" && event.preventDefault());
    window.addEventListener("keydown", heard);
    const press = (init: KeyboardEventInit) => doc.dispatchEvent(new KeyboardEvent("keydown", { ...init, cancelable: true }));
    expect(press({ key: "ArrowRight" })).toBe(true);
    // Prevented, so the browser's own search does not open.
    expect(press({ key: "f", ctrlKey: true })).toBe(false);
    window.removeEventListener("keydown", heard);
    expect(heard.mock.calls.map(([{ key, ctrlKey }]) => [key, ctrlKey])).toEqual([["ArrowRight", false], ["f", true]]);
  });

  it("passes Ctrl with the wheel on to the app and keeps the WebView from zooming", () => {
    const { doc } = page("<p>x</p>");
    const heard = vi.fn();
    window.addEventListener("wheel", heard);
    const turn = (init: WheelEventInit) => doc.body.dispatchEvent(new WheelEvent("wheel", { ...init, bubbles: true, cancelable: true }));
    expect(turn({ deltaY: -100, ctrlKey: true })).toBe(false);
    // Without Ctrl, the wheel is the book's.
    expect(turn({ deltaY: 100 })).toBe(true);
    window.removeEventListener("wheel", heard);
    expect(heard.mock.calls.map(([{ deltaY, ctrlKey }]) => [deltaY, ctrlKey])).toEqual([[-100, true]]);
  });
});
