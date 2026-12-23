import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "../i18n";
import { PanelEdge } from "./PanelEdge";

afterEach(cleanup);

/** The edge with a width of its own, like the reader keeps it. */
function show(windowWidth = 1600, start = 360) {
  const saved = vi.fn();
  function Harness() {
    const [width, setWidth] = useState(start);
    return <PanelEdge width={width} windowWidth={windowWidth} onChange={setWidth} onCommit={saved} t={messages("en")} />;
  }
  render(<Harness />);
  return { saved, edge: () => screen.getByRole("separator", { name: "Side panel width" }) };
}

describe("PanelEdge", () => {
  it("tells the limits and the width to a screen reader", () => {
    const { edge } = show();
    expect(edge().getAttribute("aria-orientation")).toBe("vertical");
    expect(edge().getAttribute("aria-valuenow")).toBe("360");
    expect(edge().getAttribute("aria-valuemin")).toBe("280");
    expect(edge().getAttribute("aria-valuemax")).toBe("960");
    expect(edge().tabIndex).toBe(0);
  });

  it("grows as the mouse goes left, stays inside the limits, and saves once, when it is released", () => {
    const { edge, saved } = show();
    fireEvent.pointerDown(edge(), { clientX: 1000, button: 0, pointerId: 1 });
    fireEvent.pointerMove(edge(), { clientX: 900, pointerId: 1 });
    expect(edge().getAttribute("aria-valuenow")).toBe("460");
    fireEvent.pointerMove(edge(), { clientX: 0, pointerId: 1 });
    expect(edge().getAttribute("aria-valuenow")).toBe("960");
    fireEvent.pointerMove(edge(), { clientX: 5000, pointerId: 1 });
    expect(edge().getAttribute("aria-valuenow")).toBe("280");
    fireEvent.pointerMove(edge(), { clientX: 700, pointerId: 1 });
    expect(saved).not.toHaveBeenCalled();
    fireEvent.pointerUp(edge(), { pointerId: 1 });
    expect(saved).toHaveBeenCalledExactlyOnceWith(660);
  });

  it("ignores the mouse moving without a button down, and the other buttons", () => {
    const { edge, saved } = show();
    fireEvent.pointerMove(edge(), { clientX: 100, pointerId: 1 });
    fireEvent.pointerDown(edge(), { clientX: 1000, button: 2, pointerId: 1 });
    fireEvent.pointerMove(edge(), { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(edge(), { pointerId: 1 });
    expect(edge().getAttribute("aria-valuenow")).toBe("360");
    expect(saved).not.toHaveBeenCalled();
  });

  it("saves what it has if the drag is cancelled", () => {
    const { edge, saved } = show();
    fireEvent.pointerDown(edge(), { clientX: 1000, button: 0, pointerId: 1 });
    fireEvent.pointerMove(edge(), { clientX: 950, pointerId: 1 });
    fireEvent.pointerCancel(edge(), { pointerId: 1 });
    expect(saved).toHaveBeenCalledExactlyOnceWith(410);
  });

  it("moves with the arrows, Home and End, and saves when the key is let go", () => {
    const { edge, saved } = show();
    fireEvent.keyDown(edge(), { key: "ArrowLeft" });
    fireEvent.keyDown(edge(), { key: "ArrowLeft" });
    expect(edge().getAttribute("aria-valuenow")).toBe("400");
    expect(saved).not.toHaveBeenCalled();
    fireEvent.keyUp(edge(), { key: "ArrowLeft" });
    expect(saved).toHaveBeenLastCalledWith(400);
    fireEvent.keyDown(edge(), { key: "ArrowRight" });
    expect(edge().getAttribute("aria-valuenow")).toBe("380");
    fireEvent.keyDown(edge(), { key: "End" });
    expect(edge().getAttribute("aria-valuenow")).toBe("960");
    fireEvent.keyDown(edge(), { key: "Home" });
    expect(edge().getAttribute("aria-valuenow")).toBe("280");
    fireEvent.keyDown(edge(), { key: "ArrowRight" });
    expect(edge().getAttribute("aria-valuenow")).toBe("280");
  });

  it("leaves the other keys alone", () => {
    const { edge, saved } = show();
    expect(fireEvent.keyDown(edge(), { key: "Tab" })).toBe(true);
    fireEvent.keyUp(edge(), { key: "Tab" });
    expect(saved).not.toHaveBeenCalled();
  });

  it("goes back to 360 on a double click, and saves it", () => {
    const { edge, saved } = show(1600, 700);
    fireEvent.doubleClick(edge());
    expect(edge().getAttribute("aria-valuenow")).toBe("360");
    expect(saved).toHaveBeenCalledExactlyOnceWith(360);
  });

  it("only goes to the default as far as a small window allows", () => {
    const { edge } = show(500, 280);
    fireEvent.doubleClick(edge());
    expect(edge().getAttribute("aria-valuenow")).toBe("280");
    expect(edge().getAttribute("aria-valuemax")).toBe("280");
  });
});
