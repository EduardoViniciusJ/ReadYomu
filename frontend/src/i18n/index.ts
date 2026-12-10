import type { UiLanguage } from "../contracts";
import { en } from "./en";
import { ptBR } from "./pt-br";

export type MessageKey = keyof typeof ptBR;
/** A language with a missing or extra key does not compile. */
export type Messages = Record<MessageKey, string>;

/** Same default as Rust; used only until the state arrives. */
export const DEFAULT_LANGUAGE: UiLanguage = "pt-BR";

const MESSAGES: Record<UiLanguage, Messages> = { "pt-BR": ptBR, en };

/** Each name is written in its own language, so it needs no translation. */
export const LANGUAGE_NAMES: Record<UiLanguage, string> = {
  "pt-BR": "Português (Brasil)",
  en: "English",
};

export function messages(language: UiLanguage): Messages {
  return MESSAGES[language];
}
