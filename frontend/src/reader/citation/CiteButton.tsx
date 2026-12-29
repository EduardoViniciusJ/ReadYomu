import { QuoteIcon } from "lucide-react";
import type { Messages } from "../../i18n";
import { Action } from "../annotations/menus";

/** "Copy citation", in the menu of the selected text. */
export function CiteButton({ onClick, t }: { onClick: () => void; t: Messages }) {
  return <Action icon={<QuoteIcon />} label={t.cite} name={t.citeName} title={t.citeName} onClick={onClick} />;
}
