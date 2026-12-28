import { DatabaseIcon, FolderOpenIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { errorKey } from "../../errors";
import type { MessageKey, Messages } from "../../i18n";
import { SettingsCard, SettingsRow } from "../SettingsCard";
import type { Section, SectionProps, SettingsGroup } from "../types";

function DataFolder({ open, t }: { open: () => Promise<void>; t: Messages }) {
  const [error, setError] = useState<MessageKey | null>(null);
  return (
    <SettingsRow name={t.dataFolderHint}>
      {error && (
        <p role="alert" className="text-destructive">
          {t[error]}
        </p>
      )}
      <Button
        onClick={() => {
          setError(null);
          open().catch((reason: unknown) => setError(errorKey(reason)));
        }}
      >
        <FolderOpenIcon />
        {t.openDataFolder}
      </Button>
    </SettingsRow>
  );
}

function useGroups({ backend, onExportNotes, t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "data",
      words: ["exportNotes", "exportHint", "dataFolder", "dataFolderHint", "openDataFolder"],
      content: (
        <SettingsCard>
          <SettingsRow name={t.exportHint}>
            <Button onClick={onExportNotes}>
              <UploadIcon />
              {t.exportNotes}…
            </Button>
          </SettingsRow>
          <DataFolder open={() => backend.openDataDir()} t={t} />
        </SettingsCard>
      ),
    },
  ];
}

export const DATA: Section = { id: "data", title: "sectionData", Icon: DatabaseIcon, useGroups };
