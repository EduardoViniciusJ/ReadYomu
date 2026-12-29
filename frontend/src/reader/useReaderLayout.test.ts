import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useReaderLayout } from "./useReaderLayout";
import type { Panel } from "./useReaderPanel";

afterEach(() => {
  cleanup();
  window.innerWidth = 1024;
});

function layout(windowWidth: number, panel: Panel | null) {
  window.innerWidth = windowWidth;
  return renderHook(() => useReaderLayout(panel, 360)).result;
}

describe("the top bar beside a panel", () => {
  // 600 px is the smallest window (900) with the interface at 150%.
  it.each(["toc", "search", "settings"] as const)("does not fit beside %s at 600 px", (panel) => {
    expect(layout(600, panel).current.barAcross).toBe(true);
  });

  it.each([900, 1280])("stays beside the panel at %i px", (width) => {
    expect(layout(width, "toc").current.barAcross).toBe(false);
    expect(layout(width, "settings").current.barAcross).toBe(false);
  });

  it("has nothing to step over without a panel", () => {
    expect(layout(600, null).current.barAcross).toBe(false);
  });

  it("is already whole when the panel is over the board", () => {
    const result = layout(600, "toc");
    act(() => result.current.setBoard("side"));
    expect(result.current.panelOver).toBe(true);
    expect(result.current.barAcross).toBe(false);
  });

  it("says how wide the panel beside it is", () => {
    expect(layout(600, "toc").current.besidePanel).toBe(280);
    expect(layout(600, "settings").current.besidePanel).toBe(360);
    expect(layout(600, null).current.besidePanel).toBe(0);
  });
});
