import type { ReadingFont } from "../../contracts";
import { SpacingIcon } from "../icons";
import { type Card, Cards, closest, Group, Steps } from "./parts";
import type { TabProps } from "./SettingsPanel";

const letters = (look: string) => (
  <span aria-hidden="true" className={`text-xl leading-6 ${look}`}>
    Aa
  </span>
);
const FONTS: Card<ReadingFont>[] = [
  { value: "serif", name: "fontSerif", icon: letters("font-serif") },
  { value: "sans", name: "fontSans", icon: letters("font-sans") },
  { value: "book", name: "fontBook", icon: letters("italic") },
];
const SPACINGS: Card<number>[] = [
  { value: 140, name: "spacingSmall", icon: <SpacingIcon lines={3} /> },
  { value: 160, name: "spacingMedium", icon: <SpacingIcon lines={4} /> },
  { value: 200, name: "spacingLarge", icon: <SpacingIcon lines={5} /> },
];

/** The letters of an EPUB or a TXT. A PDF brings its own. */
export function FontTab({ settings, change, t }: TabProps) {
  return (
    <>
      <Group title={t.font}>
        <Cards title={t.fontFamily} cards={FONTS} chosen={settings.font} onChoose={(font) => change({ font })} t={t} />
        <Steps title={t.fontSize} value={settings.fontSize} least={14} most={32} step={1} unit=" px" onChange={(fontSize) => change({ fontSize })} t={t} />
        {/* The book's own font may not have other weights. */}
        {settings.font !== "book" && (
          <Steps title={t.fontWeight} value={settings.fontWeight} least={400} most={700} step={50} unit="" onChange={(fontWeight) => change({ fontWeight })} t={t} />
        )}
      </Group>
      <Group title={t.paragraphs}>
        <Cards title={t.lineSpacing} cards={SPACINGS} chosen={closest(SPACINGS, settings.lineSpacing)} onChoose={(lineSpacing) => change({ lineSpacing })} t={t} />
      </Group>
    </>
  );
}
