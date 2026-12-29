import { expect, it } from "vitest";
import { errorKey } from "../errors";
import { ptBR } from "../i18n/pt-br";

it("tells the service from the translator on this computer", () => {
  expect(ptBR[errorKey({ code: "translator_failed" })]).toMatch(/serviço de tradução/);
  expect(ptBR[errorKey({ code: "translation_engine_missing" })]).toMatch(/não está disponível/);
  expect(ptBR[errorKey({ code: "translation_failed" })]).toMatch(/deste computador/);
});
