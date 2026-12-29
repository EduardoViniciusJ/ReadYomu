import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import type { Answer } from "./useAnswer";

export interface Notice {
  text: MessageKey;
  /** What the button does: ask again, or go to where the package is downloaded. */
  action: "retry" | "package" | null;
}

/** Trying again would not help. */
const FINAL = new Set(["translation_unsupported_pair", "translation_invalid_language", "translation_too_long", "translation_engine_missing"]);
const NO_ANSWER = "translator_unavailable";

/** What the balloon says besides the translation. */
export function noticeOf({ error, translator, skipped }: Pick<Answer, "error" | "translator" | "skipped">): Notice | null {
  if (error === "translation_model_missing") return { text: "balloonNeedsPackage", action: "package" };
  if (error) {
    const text = errorKey({ code: error });
    return { text: text === "errorUnknown" ? "balloonFailed" : text, action: FINAL.has(error) ? null : "retry" };
  }
  if (skipped.length === 0) return null;
  if (translator !== "offline") return { text: "balloonOtherAnswered", action: null };
  // One that refused or answered badly was reached.
  return { text: skipped.every(({ code }) => code === NO_ANSWER) ? "balloonNoInternet" : "balloonOnlineFailed", action: null };
}
