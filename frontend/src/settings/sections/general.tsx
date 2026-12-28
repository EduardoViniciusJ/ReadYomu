import { SlidersHorizontalIcon } from "lucide-react";
import { NativeSelect } from "../../components/ui/native-select";
import type { UiLanguage } from "../../contracts";
import { LANGUAGE_NAMES } from "../../i18n";
import { GoalControl } from "../../stats/GoalControl";
import { SettingsCard, SettingsRow } from "../SettingsCard";
import type { Section, SectionProps, SettingsGroup } from "../types";
import { UpdatesSection } from "../UpdatesSection";

/** The switch of the goal on the right, as in the other rows. */
const GOAL_ROW = "flex min-h-13 flex-wrap items-center gap-x-6 gap-y-3 py-2.5 [&>label:first-child]:w-full [&>label:first-child]:flex-row-reverse [&>label:first-child]:justify-between [&>label:first-child]:font-normal";

function useGroups({ backend, snapshot, save, checkNow, t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "basics",
      words: ["language", "dailyGoal", "goalMinutes"],
      content: (
        <SettingsCard>
          <SettingsRow name={t.language}>
            <NativeSelect
              className="w-48"
              aria-label={t.language}
              value={snapshot.uiLanguage}
              onChange={(event) => void save(() => backend.setUiLanguage(event.target.value as UiLanguage))}
            >
              {Object.entries(LANGUAGE_NAMES).map(([language, name]) => (
                <option key={language} value={language}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </SettingsRow>
          <div className={GOAL_ROW}>
            <GoalControl goal={snapshot.dailyGoalMinutes} onGoal={(minutes) => void save(() => backend.setDailyGoal(minutes))} t={t} />
          </div>
        </SettingsCard>
      ),
    },
    {
      id: "updates",
      words: ["updates", "checkOnOpen", "checkNow", "currentVersion"],
      content: (
        <UpdatesSection
          backend={backend}
          checkOnOpen={snapshot.checkUpdates}
          onCheckOnOpen={(enabled) => void save(() => backend.setCheckUpdates(enabled))}
          checkNow={checkNow}
          t={t}
        />
      ),
    },
  ];
}

export const GENERAL: Section = { id: "general", title: "sectionGeneral", Icon: SlidersHorizontalIcon, restore: "general", useGroups };
