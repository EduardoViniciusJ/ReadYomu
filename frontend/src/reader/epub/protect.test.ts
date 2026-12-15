import { describe, expect, it, vi } from "vitest";
import { protectPage } from "./protect";

function page(body: string) {
  const doc = document.implementation.createHTMLDocument("page");
  doc.body.innerHTML = body;
  const controls = { goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), show: vi.fn(), clearMark: vi.fn() };
  protectPage(doc, controls);
  return { doc, controls };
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

  it("turns the page with the arrow keys while the book has the focus", () => {
    const { doc, controls } = page("<p>x</p>");
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", ctrlKey: true }));
    expect(controls.goRight).toHaveBeenCalledOnce();
    expect(controls.goLeft).toHaveBeenCalledOnce();
  });
});
