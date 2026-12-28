import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { MenuButton, MenuItem } from "../components/ui/menu";
import type { Messages } from "../i18n";
import { useCloseOnBlur } from "./useCloseOnBlur";

/** One line of the "⋯" menu. A new tool of the reader is one more of these. */
export interface ReaderTool {
  name: string;
  Icon: LucideIcon;
  /** Its shortcut, as the menu writes it. */
  keys?: string;
  /** For what is on or off. */
  on?: boolean;
  /** Why it cannot be used fully; it can still be chosen. */
  note?: string | null;
  disabled?: boolean;
  /** The answer is in the line itself. */
  keepOpen?: boolean;
  onChoose: () => void;
}

/** The tools of the reader that are not used all the time. */
export function ToolsMenu({ tools, t }: { tools: ReaderTool[]; t: Messages }) {
  const [open, setOpen] = useState(false);
  useCloseOnBlur(open, setOpen);
  return (
    <MenuButton
      wide
      label={t.moreTools}
      title={t.moreTools}
      className="size-9.5"
      open={open}
      onOpenChange={setOpen}
      items={({ menu, afterClose }) =>
        tools.map(({ name, onChoose, on, keepOpen, ...tool }) => (
          // Chosen, it may open something that takes the focus: only after the menu gave it back.
          <MenuItem key={name} menu={menu} checked={on} keepOpen={keepOpen} onSelect={() => (keepOpen ? onChoose() : afterClose(onChoose))} {...tool}>
            {name}
          </MenuItem>
        ))
      }
    />
  );
}
