import { SparklesIcon } from "lucide-react";
import type { Messages } from "../../i18n";
import { Action } from "../annotations/menus";

/** "Explain with AI", in the menu of the selected text. */
export function ExplainButton({ onClick, t }: { onClick: () => void; t: Messages }) {
  return <Action icon={<SparklesIcon />} label={t.explain} name={t.explainWithAi} title={t.explainWithAi} onClick={onClick} />;
}
