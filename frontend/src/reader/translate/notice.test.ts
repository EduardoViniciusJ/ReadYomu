import { describe, expect, it } from "vitest";
import { noticeOf } from "./notice";

const skipped = (...codes: string[]) => codes.map((code) => ({ translator: "google" as const, code }));

describe("noticeOf", () => {
  it("has nothing to say when the chosen translator answered", () => {
    expect(noticeOf({ error: null, translator: "google", skipped: [] })).toBeNull();
    expect(noticeOf({ error: null, translator: null, skipped: [] })).toBeNull();
  });

  it("says who took over, and why", () => {
    expect(noticeOf({ error: null, translator: "offline", skipped: skipped("translator_unavailable", "translator_unavailable") })).toEqual({ text: "balloonNoInternet", action: null });
    expect(noticeOf({ error: null, translator: "offline", skipped: skipped("translator_blocked", "translator_unavailable") })).toEqual({ text: "balloonOnlineFailed", action: null });
    expect(noticeOf({ error: null, translator: "bing", skipped: skipped("translator_unavailable") })).toEqual({ text: "balloonOtherAnswered", action: null });
  });

  it.each([
    ["translation_model_missing", "balloonNeedsPackage", "package"],
    ["translation_unsupported_pair", "errorTranslationPair", null],
    ["translation_invalid_language", "errorTranslationPair", null],
    ["translation_too_long", "errorTranslationTooLong", null],
    ["translation_engine_missing", "errorTranslationEngine", null],
    ["translator_unavailable", "errorTranslatorUnavailable", "retry"],
    ["translator_blocked", "errorTranslatorBlocked", "retry"],
    ["translator_failed", "errorTranslatorFailed", "retry"],
    ["translation_failed", "errorTranslationFailed", "retry"],
    ["translation_outdated", "errorTranslationOutdated", "retry"],
    ["something_new", "balloonFailed", "retry"],
  ])("explains %s", (error, text, action) => {
    expect(noticeOf({ error, translator: null, skipped: [] })).toEqual({ text, action });
    // What was translated before does not hide why it stopped.
    expect(noticeOf({ error, translator: "bing", skipped: skipped("translator_failed") })).toEqual({ text, action });
  });
});
