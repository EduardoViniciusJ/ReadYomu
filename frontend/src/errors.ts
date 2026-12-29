import type { CommandError } from "./contracts";
import type { MessageKey } from "./i18n";

const KEYS = new Map<string, MessageKey>([
  ["unsupported_language", "errorUnsupportedLanguage"],
  ["unsupported_theme", "errorUnsupportedTheme"],
  ["invalid_reading_settings", "errorReadingSettings"],
  ["invalid_ui_scale", "errorUiScale"],
  ["invalid_terminal_font_size", "errorTerminalFontSize"],
  ["unknown_settings_section", "errorUnknown"],
  ["data_folder_not_opened", "errorDataFolder"],
  ["invalid_speech_settings", "errorSpeechSettings"],
  ["invalid_comfort_settings", "errorComfortSettings"],
  ["search_query_too_long", "errorQueryTooLong"],
  ["invalid_link", "errorInvalidLink"],
  ["link_not_opened", "errorLinkNotOpened"],
  ["book_link_invalid", "errorBookLinkInvalid"],
  ["book_link_book_missing", "errorBookLinkBook"],
  ["book_link_item_missing", "errorBookLinkItem"],
  ["invalid_anchor", "errorInvalidAnchor"],
  ["invalid_pdf_view", "errorInvalidPdfView"],
  ["invalid_quote", "errorInvalidQuote"],
  ["invalid_color", "errorInvalidColor"],
  ["invalid_color_name", "errorInvalidColorName"],
  ["color_name_too_long", "errorColorNameTooLong"],
  ["note_empty", "errorNoteEmpty"],
  ["note_too_long", "errorNoteTooLong"],
  ["ai_edit_outdated", "errorAiEditOutdated"],
  ["canvas_full", "errorCanvasFull"],
  ["canvas_text_too_long", "errorCanvasTextTooLong"],
  ["invalid_image", "errorInvalidImage"],
  ["image_too_large", "errorImageTooLarge"],
  ["canvas_images_full", "errorCanvasImagesFull"],
  ["canvas_not_exported", "errorCanvasNotExported"],
  ["canvas_export_too_large", "errorCanvasExportTooLarge"],
  ["notes_not_saved", "errorNotesNotSaved"],
  ["notebook_too_long", "errorNotebookTooLong"],
  ["preferences_not_saved", "errorPreferencesNotSaved"],
  ["invalid_daily_goal", "errorInvalidDailyGoal"],
  ["reader_unavailable", "errorReaderUnavailable"],
  ["unsupported_format", "errorUnsupportedFormat"],
  ["invalid_path", "errorInvalidPath"],
  ["too_many_files", "errorTooManyFiles"],
  ["file_unreadable", "errorFileUnreadable"],
  ["file_too_large", "errorFileTooLarge"],
  ["archive_limits_exceeded", "errorFileTooLarge"],
  ["too_many_pages", "errorFileTooLarge"],
  ["invalid_book", "errorInvalidBook"],
  ["unsafe_entry_name", "errorInvalidBook"],
  ["read_timed_out", "errorInvalidBook"],
  ["drm_protected", "errorDrmProtected"],
  ["password_protected", "errorPasswordProtected"],
  ["pdf_engine_missing", "errorPdfEngineMissing"],
  ["not_found", "errorBookNotFound"],
  ["collection_name_taken", "errorCollectionNameTaken"],
  ["collection_not_found", "errorCollectionNotFound"],
  ["book_file_missing", "errorBookFileMissing"],
  ["database_error", "errorDatabase"],
  ["database_migration_failed", "errorDatabase"],
  ["database_too_new", "errorDatabaseTooNew"],
  ["update_unavailable", "errorUpdateUnavailable"],
  ["update_signature_invalid", "errorUpdateSignature"],
  ["update_insecure", "errorUpdateInsecure"],
  ["update_failed", "errorUpdateFailed"],
  ["terminal_unavailable", "errorTerminalUnavailable"],
  ["terminal_not_found", "errorTerminalNotFound"],
  ["terminal_limit", "errorTerminalLimit"],
  ["ai_not_installed", "errorAiNotInstalled"],
  ["ai_sidecar_missing", "errorAiSidecarMissing"],
  ["ai_config_not_saved", "errorAiConfigNotSaved"],
  ["ai_chat_not_found", "errorAiChatNotFound"],
  ["ai_chat_limit", "errorAiChatLimit"],
  ["user_memory_full", "errorUserMemoryFull"],
  ["invalid_program_path", "errorInvalidProgramPath"],
  ["unsupported_path", "errorUnsupportedPath"],
  ["invalid_citation", "errorInvalidCitation"],
  ["incomplete_citation", "citeIncomplete"],
  ["online_notice_needed", "errorOnlineNotice"],
  ["translation_text_empty", "errorTranslationEmpty"],
  ["translation_too_long", "errorTranslationTooLong"],
  ["translation_invalid_language", "errorTranslationPair"],
  ["translation_unsupported_pair", "errorTranslationPair"],
  ["translation_model_missing", "errorTranslationModel"],
  ["translation_engine_missing", "errorTranslationEngine"],
  ["translation_failed", "errorTranslationFailed"],
  ["translation_outdated", "errorTranslationOutdated"],
  ["translator_failed", "errorTranslatorFailed"],
  ["translator_blocked", "errorTranslatorBlocked"],
  ["translator_unavailable", "errorTranslatorUnavailable"],
  ["package_network", "errorPackageNetwork"],
  ["package_disk", "errorPackageDisk"],
  ["package_corrupted", "errorPackageCorrupted"],
  ["package_busy", "errorPackageBusy"],
  ["package_not_found", "errorUnknown"],
  ["invalid_word", "errorInvalidWord"],
  ["vocabulary_not_saved", "errorVocabularyNotSaved"],
  ["word_too_long", "errorWordTooLong"],
  ["word_sentence_too_long", "errorWordSentenceTooLong"],
  ["word_translation_too_long", "errorWordTranslationTooLong"],
]);

function isCommandError(error: unknown): error is CommandError {
  return typeof error === "object" && error !== null && "code" in error;
}

/** Whether a call was refused with this code. */
export const isRefused = (error: unknown, code: string) => isCommandError(error) && error.code === code;

/** Text key for a failed call; unknown errors never leak their content. */
export function errorKey(error: unknown): MessageKey {
  return (isCommandError(error) && KEYS.get(error.code)) || "errorUnknown";
}

/** The same for a book that did not open: the general text says so. */
export function openErrorKey(error: unknown): MessageKey {
  const key = errorKey(error);
  return key === "errorUnknown" ? "errorBookNotOpened" : key;
}
