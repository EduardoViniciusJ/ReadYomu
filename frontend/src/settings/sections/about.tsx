import { InfoIcon } from "lucide-react";
import { useState } from "react";
import { version } from "../../../package.json";
import { Button } from "../../components/ui/button";
import type { Messages } from "../../i18n";
import { SettingsCard, SettingsRow } from "../SettingsCard";
import type { Section, SectionProps, SettingsGroup } from "../types";

/** The notices of the third parties, the same file that goes with the code. */
function Licenses({ t }: { t: Messages }) {
  const [notice, setNotice] = useState<string | null>(null);
  const toggle = () => {
    if (notice !== null) setNotice(null);
    // Read only when asked for: nobody else needs it.
    else void import("virtual:notice").then((file) => setNotice(file.default));
  };
  return (
    <>
      <SettingsRow name={t.licenses}>
        <Button aria-expanded={notice !== null} onClick={toggle}>
          {notice === null ? t.showLicenses : t.hideLicenses}
        </Button>
      </SettingsRow>
      {notice !== null && (
        <pre tabIndex={0} aria-label={t.licenses} className="max-h-96 overflow-auto py-3 text-xs whitespace-pre-wrap">
          {notice}
        </pre>
      )}
    </>
  );
}

function useGroups({ t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "about",
      words: ["about", "appVersion", "licenses"],
      content: (
        <SettingsCard>
          <SettingsRow name="ReadYomu">
            <span className="text-muted-foreground">
              {t.appVersion} {version}
            </span>
          </SettingsRow>
          <Licenses t={t} />
        </SettingsCard>
      ),
    },
  ];
}

export const ABOUT: Section = { id: "about", title: "about", Icon: InfoIcon, useGroups };
