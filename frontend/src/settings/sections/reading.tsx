import { BookOpenIcon } from "lucide-react";
import { useMemo } from "react";
import type { BookFormat } from "../../contracts";
import { ColorNamesForm } from "../../reader/annotations/ColorNamesForm";
import { useComfort } from "../../reader/comfort/useComfort";
import { BarsSwitch, ClickToTurn, FlowCards } from "../../reader/settings/BehaviorTab";
import { ComfortTab } from "../../reader/settings/ComfortTab";
import { FontTab } from "../../reader/settings/FontTab";
import { LayoutTab } from "../../reader/settings/LayoutTab";
import { Group } from "../../reader/settings/parts";
import type { TabProps } from "../../reader/settings/SettingsPanel";
import { ThemeTab } from "../../reader/settings/ThemeTab";
import { useReaderSettings } from "../../reader/useReaderSettings";
import { Block } from "../Block";
import type { Section, SectionProps, SettingsGroup } from "../types";

/** The same components and data as the "Aa" panel of the reader. */
function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  // What the hooks save also reaches the state of the app, and their errors stay.
  const saving = useMemo(
    () => ({
      ...backend,
      setReadingSettings: (next: Parameters<typeof backend.setReadingSettings>[0]) => {
        const reply = backend.setReadingSettings(next);
        void save(() => reply);
        return reply;
      },
      setComfortSettings: (next: Parameters<typeof backend.setComfortSettings>[0]) => {
        const reply = backend.setComfortSettings(next);
        void save(() => reply);
        return reply;
      },
    }),
    [backend, save],
  );
  const { settings, changeSettings } = useReaderSettings(saving, snapshot.readingSettings);
  const { comfort, changeComfort } = useComfort(saving, snapshot.comfort);
  const props = (format: BookFormat): TabProps => ({
    settings,
    format,
    change: (next) => changeSettings({ ...settings, ...next }),
    comfort,
    changeComfort,
    t,
  });
  const byPages = settings.textFlow === "pages" || settings.pdfFlow === "pages";
  return [
    {
      id: "behavior",
      words: ["clickToTurn", "clickToTurnHint", "barsAlwaysVisible", "barsAlwaysVisibleHint", "readerBars", "turning"],
      content: (
        <Group>
          {byPages && <ClickToTurn {...props("epub")} />}
          <BarsSwitch {...props("epub")} />
        </Group>
      ),
    },
    {
      id: "epub",
      words: [
        "epubAndTxt", "turning", "howToTurn", "flowPages", "flowScroll", "font", "fontFamily", "fontSize", "fontWeight", "lineSpacing", "paragraphs",
        "tabLayout", "pageMargin", "columnWidth", "columns", "pageTheme", "lineColors",
        "lineGradient", "lineThree", "gradientColors", "trioColors",
      ],
      content: (
        <Block title={t.epubAndTxt}>
          <Group title={t.turning}>
            <FlowCards {...props("epub")} />
          </Group>
          <FontTab {...props("epub")} />
          <LayoutTab {...props("epub")} />
          <ThemeTab {...props("epub")} />
        </Block>
      ),
    },
    {
      id: "pdf",
      words: ["pdf", "turning", "howToTurn", "flowPages", "flowScroll", "pdfPages", "pdfFit", "zoom", "pagesSideBySide", "pageTheme", "keepImages"],
      content: (
        <Block title={t.pdf}>
          <Group title={t.turning}>
            <FlowCards {...props("pdf")} />
          </Group>
          <LayoutTab {...props("pdf")} />
          <ThemeTab {...props("pdf")} />
        </Block>
      ),
    },
    {
      id: "colorNames",
      words: ["colorNames", "colorNamesHint", "highlightColor", "colorYellow", "colorGreen", "colorBlue", "colorPink", "colorOrange"],
      content: (
        <Block title={t.colorNames}>
          <ColorNamesForm t={t} />
        </Block>
      ),
    },
    {
      id: "comfort",
      words: ["tabComfort", "ruler", "rulerHint", "warmLight", "restReminder", "restHint"],
      content: (
        <Block title={t.tabComfort}>
          <ComfortTab {...props("epub")} />
        </Block>
      ),
    },
  ];
}

export const READING: Section = { id: "reading", title: "sectionReading", Icon: BookOpenIcon, restore: "reading", useGroups };
