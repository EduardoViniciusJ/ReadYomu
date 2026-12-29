// Development only, part of sampleBackend.ts: the names of the highlight colors in memory.
import type { ColorNames, ColorNameStore } from "../contracts";

export function sampleColorNames(names: ColorNames = {}): ColorNameStore {
  return {
    getColorNames: async () => names,
    setColorName: async (color, name) => {
      // As in Rust: single spaces, a limit, and nothing is no name.
      const kept = name.trim().replace(/\s+/g, " ");
      if (kept.length > 30) throw { code: "color_name_too_long" };
      const { [color]: _old, ...others } = names;
      names = kept ? { ...others, [color]: kept } : others;
      return names;
    },
  };
}
