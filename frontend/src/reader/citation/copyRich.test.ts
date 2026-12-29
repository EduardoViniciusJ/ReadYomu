import { afterEach, describe, expect, it, vi } from "vitest";
import { copyRich } from "./copyRich";

afterEach(() => vi.unstubAllGlobals());

describe("copying", () => {
  it("puts the rich and the plain text on the clipboard", async () => {
    let items: Record<string, Blob> = {};
    vi.stubGlobal("ClipboardItem", class { constructor(data: Record<string, Blob>) { items = data; } });
    const write = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { write } });
    await copyRich({ html: "<p><b>a</b></p>", text: "a" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(Object.keys(items)).toEqual(["text/html", "text/plain"]);
    expect([items["text/html"]?.size, items["text/plain"]?.size]).toEqual([15, 1]);
  });

  it("writes the plain text where there is no rich clipboard", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("ClipboardItem", undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await copyRich({ html: "<p>a</p>", text: "a" });
    expect(writeText).toHaveBeenCalledWith("a");
  });
});
