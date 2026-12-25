import type { Flow } from "../../contracts";
import type { MessageKey } from "../../i18n";
import { PagesIcon } from "../../library/icons";
import { ScrollIcon } from "../icons";
import { type Card, Cards, Group, Switch } from "./parts";
import type { TabProps } from "./SettingsPanel";

const FLOWS: Card<Flow>[] = [
  { value: "pages", name: "flowPages", icon: <PagesIcon /> },
  { value: "scroll", name: "flowScroll", icon: <ScrollIcon /> },
];

/** Only to look up: they cannot be changed. The keys are in useShortcuts.ts and PdfScroller.tsx. */
const SHORTCUTS: { keys: string[]; name: MessageKey; onlyPdf?: boolean }[] = [
  { keys: ["←", "→"], name: "turnPages" },
  { keys: ["Ctrl", "F"], name: "searchBook" },
  { keys: ["Ctrl", "G"], name: "goTo" },
  { keys: ["Ctrl", "D"], name: "bookmark" },
  { keys: ["Ctrl", "M"], name: "noteHere" },
  { keys: ["Ctrl", "H"], name: "nextHighlight" },
  { keys: ["Ctrl", "+", "−"], name: "zoom", onlyPdf: true },
  { keys: ["Ctrl", "0"], name: "fitPage", onlyPdf: true },
  { keys: ["F11"], name: "fullScreen" },
  { keys: ["Esc"], name: "closeOne" },
];

export function BehaviorTab({ settings, format, change, t }: TabProps) {
  const pdf = format === "pdf";
  const flow = pdf ? settings.pdfFlow : settings.textFlow;
  return (
    <>
      <Group title={t.turning}>
        <Cards title={t.howToTurn} cards={FLOWS} chosen={flow} onChoose={(next) => change(pdf ? { pdfFlow: next } : { textFlow: next })} t={t} />
        {flow === "pages" && <Switch title={t.clickToTurn} hint={t.clickToTurnHint} on={settings.clickToTurn} onChange={(clickToTurn) => change({ clickToTurn })} />}
      </Group>
      <Group title={t.shortcuts}>
        <dl>
          {SHORTCUTS.filter(({ onlyPdf }) => pdf || !onlyPdf).map(({ keys, name }) => (
            <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
              <dt>{t[name]}</dt>
              <dd className="flex shrink-0 gap-1">
                {keys.map((key) => (
                  <kbd key={key} className="kbd kbd-sm">
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Group>
    </>
  );
}
