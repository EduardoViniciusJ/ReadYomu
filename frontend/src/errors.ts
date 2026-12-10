import type { CommandError } from "./contracts";

const MESSAGES = new Map([["unsupported_language", "Este idioma não é suportado."]]);
const FALLBACK = "Algo deu errado. Tente de novo.";

function isCommandError(error: unknown): error is CommandError {
  return typeof error === "object" && error !== null && "code" in error;
}

/** Friendly text for a failed call; unknown errors never leak their content. */
export function errorMessage(error: unknown): string {
  return (isCommandError(error) && MESSAGES.get(error.code)) || FALLBACK;
}
