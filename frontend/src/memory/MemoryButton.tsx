import { BrainIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import type { Messages } from "../i18n";
import { useOpenMemory } from "./MemoryCenter";

/** Opens what the AI remembers. Nothing where there is no memory to open. */
export function MemoryButton({ iconOnly = false, t }: { iconOnly?: boolean; t: Messages }) {
  const open = useOpenMemory();
  if (!open) return null;
  if (iconOnly) {
    return (
      <IconButton className="ml-auto" aria-label={t.memory} onClick={open}>
        <BrainIcon />
      </IconButton>
    );
  }
  return (
    <Button variant="ghost" className="self-start" onClick={open}>
      <BrainIcon />
      {t.memory}
    </Button>
  );
}
