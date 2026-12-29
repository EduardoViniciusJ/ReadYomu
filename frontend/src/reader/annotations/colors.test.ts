import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindColor, lastColor, rememberColor } from "./colors";

describe("the last highlight color", () => {
  const save = vi.fn();
  beforeEach(() => {
    bindColor("yellow", save);
    save.mockClear();
  });

  it("is the saved one", () => {
    bindColor("pink", save);
    expect(lastColor()).toBe("pink");
    expect(save).not.toHaveBeenCalled();
  });

  it("is saved when another one is used", () => {
    rememberColor("green");
    expect(lastColor()).toBe("green");
    expect(save).toHaveBeenCalledExactlyOnceWith("green");
  });

  it("keeps the newest one while saves are on the way, and saves one after the other", async () => {
    const done: (() => void)[] = [];
    const slow = vi.fn(() => new Promise<void>((resolve) => done.push(resolve)));
    bindColor("yellow", slow);

    rememberColor("green");
    rememberColor("blue");
    expect(slow.mock.calls).toEqual([["green"]]);

    // The state that answers the first save.
    bindColor("green", slow);
    expect(lastColor()).toBe("blue");
    done[0]?.();
    await vi.waitFor(() => expect(slow.mock.calls).toEqual([["green"], ["blue"]]));
    done[1]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // With nothing pending, the saved one counts again.
    bindColor("pink", slow);
    expect(lastColor()).toBe("pink");
  });

  it("is not saved again when it is the same", () => {
    rememberColor("yellow");
    expect(save).not.toHaveBeenCalled();
  });
});
