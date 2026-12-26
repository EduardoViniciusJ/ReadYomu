import { MoveHorizontalIcon, MoveVerticalIcon, ZoomInIcon } from "lucide-react";
import type { Columns, PdfFit } from "../../contracts";
import { ColumnsIcon, LinesIcon } from "../icons";
import { type Card, Cards, closest, Group, Steps } from "./parts";
import type { TabProps } from "./SettingsPanel";

const WIDTHS: Card<number>[] = [
  { value: 560, name: "widthNarrow", icon: <LinesIcon lines={8} /> },
  { value: 680, name: "widthMedium", icon: <LinesIcon lines={12} /> },
  { value: 840, name: "widthWide", icon: <LinesIcon lines={16} /> },
];
const COLUMNS: Card<Columns>[] = [
  { value: "one", name: "columnsOne", icon: <ColumnsIcon count={1} /> },
  { value: "two", name: "columnsTwo", icon: <ColumnsIcon count={2} /> },
  { value: "auto", name: "columnsAuto", icon: <ColumnsIcon count="auto" /> },
];
const FITS: Card<PdfFit>[] = [
  { value: "page", name: "fitPageShort", icon: <MoveVerticalIcon /> },
  { value: "width", name: "fitWidthShort", icon: <MoveHorizontalIcon /> },
  { value: "zoom", name: "zoom", icon: <ZoomInIcon /> },
];

export function LayoutTab({ settings, format, change, t }: TabProps) {
  if (format === "pdf") {
    return (
      <Group title={t.pdfPages}>
        <Cards title={t.pdfFit} cards={FITS} chosen={settings.pdfFit} onChoose={(pdfFit) => change({ pdfFit })} t={t} />
        {settings.pdfFit === "zoom" && (
          <Steps title={t.zoom} value={settings.pdfZoom} least={50} most={400} step={5} unit="%" onChange={(pdfZoom) => change({ pdfZoom })} t={t} />
        )}
        <Cards title={t.pagesSideBySide} cards={COLUMNS} chosen={settings.pdfPages} onChoose={(pdfPages) => change({ pdfPages })} t={t} />
      </Group>
    );
  }
  return (
    <Group title={t.tabLayout}>
      <Steps title={t.pageMargin} value={settings.pageMargin} least={0} most={120} step={8} unit=" px" onChange={(pageMargin) => change({ pageMargin })} t={t} />
      <Cards title={t.columnWidth} cards={WIDTHS} chosen={closest(WIDTHS, settings.columnWidth)} onChoose={(columnWidth) => change({ columnWidth })} t={t} />
      {/* A page that scrolls is one long column. */}
      {settings.textFlow === "pages" && <Cards title={t.columns} cards={COLUMNS} chosen={settings.columns} onChoose={(columns) => change({ columns })} t={t} />}
    </Group>
  );
}
