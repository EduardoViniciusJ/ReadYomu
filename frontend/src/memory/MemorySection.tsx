import { BrainIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import type { Messages } from "../i18n";
import { SettingsCard, SettingsRow } from "../settings/SettingsCard";
import { useOpenMemory } from "./MemoryCenter";

/** The line of the Settings that opens the memory. */
export function MemorySection({ t }: { t: Messages }) {
  const open = useOpenMemory();
  if (!open) return null;
  return (
    <SettingsCard id="settings-memory" Icon={BrainIcon} title={t.memory}>
      <SettingsRow name={t.memoryHint}>
        <Button onClick={open}>{t.memorySee}</Button>
      </SettingsRow>
    </SettingsCard>
  );
}
