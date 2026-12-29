import { LanguagesIcon } from "lucide-react";
import type { Messages } from "../../i18n";
import { Action } from "../annotations/menus";

/** "Translate", in the menu of the selected text. */
export function TranslateButton({ onClick, t }: { onClick: () => void; t: Messages }) {
  return <Action icon={<LanguagesIcon />} label={t.translate} name={t.translateName} title={t.translateName} onClick={onClick} />;
}
