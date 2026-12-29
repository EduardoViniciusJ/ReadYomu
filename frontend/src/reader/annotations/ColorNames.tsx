import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ColorNames, ColorNameStore, HighlightColor } from "../../contracts";
import type { Messages } from "../../i18n";
import { COLORS } from "./colors";
import { type ColorDrafts, useColorDrafts } from "./useColorDrafts";

interface ColorNaming {
  names: ColorNames;
  /** Rejects when Rust refuses the name; then nothing changes. */
  rename: (color: HighlightColor, name: string) => Promise<void>;
  drafts: ColorDrafts;
  type: (color: HighlightColor, text: string) => void;
  save: (color: HighlightColor) => Promise<void>;
  saveAll: () => Promise<ColorDrafts>;
}

const Naming = createContext<ColorNaming>({
  names: {},
  rename: async () => {},
  drafts: {},
  type: () => {},
  save: async () => {},
  saveAll: async () => ({}),
});

/** What the user calls each highlight color, for every screen. */
export function ColorNamesProvider({ backend, children }: { backend: ColorNameStore; children: ReactNode }) {
  const [names, setNames] = useState<ColorNames>({});
  useEffect(() => {
    // One saved while the list was on its way is newer, also when it took the name away.
    // If the list never comes, the colors go by their own names.
    backend.getColorNames().then((saved) => setNames((now) => ({ ...saved, ...now })), () => {});
  }, [backend]);
  const rename = useCallback(
    async (color: HighlightColor, name: string) => {
      const saved = await backend.setColorName(color, name);
      setNames((now) => ({ ...now, [color]: saved[color] }));
    },
    [backend],
  );
  const { drafts, type, save, saveAll } = useColorDrafts(names, rename);
  const naming = useMemo(() => ({ names, rename, drafts, type, save, saveAll }), [names, rename, drafts, type, save, saveAll]);
  return <Naming value={naming}>{children}</Naming>;
}

export function useColorNames(t: Messages) {
  const naming = useContext(Naming);
  const own = (color: HighlightColor) => t[COLORS.find((each) => each.color === color)?.name ?? "colorYellow"];
  /** The name the user gave, or the color's own. */
  const nameOf = (color: HighlightColor) => naming.names[color] ?? own(color);
  return { ...naming, nameOf };
}
