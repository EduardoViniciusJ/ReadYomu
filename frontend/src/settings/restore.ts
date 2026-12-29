import type { AppSnapshot, Backend, PreferencesSection } from "../contracts";

/** The calls that bring `section` back to what `before` had. */
export function undoSteps(backend: Backend, section: PreferencesSection, before: AppSnapshot): (() => Promise<AppSnapshot>)[] {
  const steps: Record<PreferencesSection, (() => Promise<AppSnapshot>)[]> = {
    general: [
      () => backend.setUiLanguage(before.uiLanguage),
      () => backend.setCheckUpdates(before.checkUpdates),
      () => backend.setDailyGoal(before.dailyGoalMinutes),
    ],
    appearance: [() => backend.setUiTheme(before.uiTheme), () => backend.setUiScale(before.uiScale)],
    reading: [() => backend.setReadingSettings(before.readingSettings), () => backend.setComfortSettings(before.comfort)],
    voice: [() => backend.setSpeechSettings(before.speech)],
    // The notice stays accepted, so nothing asks for it again.
    translation: [() => backend.setTranslator(before.translation.translator, false)],
    ai: [() => backend.setTerminalFontSize(before.terminalFontSize)],
  };
  return steps[section];
}
