import { FilesIcon, ScrollTextIcon } from "lucide-react";
import { Kbd } from "../../components/ui/kbd";
import type { Flow } from "../../contracts";
import type { MessageKey } from "../../i18n";
import { PDF_KEYS, READER_KEYS, type Shortcut } from "../../keys";
import { type Card, Cards, Group, Switch } from "./parts";
import type { TabProps } from "./SettingsPanel";

const FLOWS: Card<Flow>[] = [
  { value: "pages", name: "flowPages", icon: <FilesIcon /> },
  { value: "scroll", name: "flowScroll", icon: <ScrollTextIcon /> },
];

/** Only to look up: they cannot be changed. The keys come from the table in keys.ts. */
const SHORTCUTS: { keys: Shortcut[]; name: MessageKey; onlyPdf?: boolean }[] = [
  { keys: [READER_KEYS.left, READER_KEYS.right], name: "turnPages" },
  { keys: [READER_KEYS.search], name: "searchBook" },
  { keys: [READER_KEYS.goTo], name: "goTo" },
  { keys: [READER_KEYS.bookmark], name: "bookmark" },
  { keys: [READER_KEYS.note], name: "noteHere" },
  { keys: [READER_KEYS.marker], name: "toolMarker" },
  { keys: [READER_KEYS.nextHighlight], name: "nextHighlight" },
  { keys: [READER_KEYS.prevBookHighlight, READER_KEYS.nextBookHighlight], name: "bookHighlights" },
  { keys: [PDF_KEYS.zoomIn, PDF_KEYS.zoomOut], name: "zoom", onlyPdf: true },
  { keys: [PDF_KEYS.zoomReset], name: "fitPage", onlyPdf: true },
  { keys: [READER_KEYS.fullScreen], name: "fullScreen" },
  { keys: [READER_KEYS.escape], name: "closeOne" },
];

type FlowProps = Pick<TabProps, "settings" | "format" | "change" | "t">;

/** Pages or scroll, for this kind of book. */
export function FlowCards({ settings, format, change, t }: FlowProps) {
  const pdf = format === "pdf";
  const flow = pdf ? settings.pdfFlow : settings.textFlow;
  return <Cards title={t.howToTurn} cards={FLOWS} chosen={flow} onChoose={(next) => change(pdf ? { pdfFlow: next } : { textFlow: next })} t={t} />;
}

/** The same for every kind of book, and only about pages. */
export function ClickToTurn({ settings, change, t }: FlowProps) {
  return <Switch title={t.clickToTurn} hint={t.clickToTurnHint} on={settings.clickToTurn} onChange={(clickToTurn) => change({ clickToTurn })} />;
}

export function BarsSwitch({ settings, change, t }: FlowProps) {
  return <Switch title={t.barsAlwaysVisible} hint={t.barsAlwaysVisibleHint} on={settings.barsAlwaysVisible} onChange={(barsAlwaysVisible) => change({ barsAlwaysVisible })} />;
}

export function BehaviorTab(props: TabProps) {
  const { settings, format, t } = props;
  const pdf = format === "pdf";
  const flow = pdf ? settings.pdfFlow : settings.textFlow;
  return (
    <>
      <Group title={t.turning}>
        <FlowCards {...props} />
        {flow === "pages" && <ClickToTurn {...props} />}
      </Group>
      <Group title={t.readerBars}>
        <BarsSwitch {...props} />
      </Group>
      <Group title={t.shortcuts}>
        <dl>
          {SHORTCUTS.filter(({ onlyPdf }) => pdf || !onlyPdf).map(({ keys, name }) => (
            <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
              <dt>{t[name]}</dt>
              <dd className="flex shrink-0 gap-1">
                {keys.map(({ shown }) => (
                  <Kbd key={shown}>
                    {shown}
                  </Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Group>
    </>
  );
}
