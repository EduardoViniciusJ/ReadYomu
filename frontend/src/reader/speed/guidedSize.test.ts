import { describe, expect, it } from "vitest";
import { guidedSize } from "./guidedSize";

describe("the size of the word of the speed reading", () => {
  it("is the usual one at 100%", () => {
    expect(guidedSize(3, 100)).toBe("min(64px, 7vw, 25vw)");
  });

  it("keeps its largest size on the screen when the interface is larger", () => {
    // 64 px of the screen are 51.2 px of a page enlarged by 125%.
    expect(guidedSize(3, 125)).toBe("min(51.2px, 7vw, 25vw)");
  });
});
