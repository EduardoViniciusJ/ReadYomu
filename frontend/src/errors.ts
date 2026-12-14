import type { CommandError } from "./contracts";
import type { MessageKey } from "./i18n";

const KEYS = new Map<string, MessageKey>([
  ["unsupported_language", "errorUnsupportedLanguage"],
  ["unsupported_theme", "errorUnsupportedTheme"],
  ["preferences_not_saved", "errorPreferencesNotSaved"],
  ["reader_unavailable", "errorReaderUnavailable"],
]);

function isCommandError(error: unknown): error is CommandError {
  return typeof error === "object" && error !== null && "code" in error;
}

/** Text key for a failed call; unknown errors never leak their content. */
export function errorKey(error: unknown): MessageKey {
  return (isCommandError(error) && KEYS.get(error.code)) || "errorUnknown";
}
