import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { ColorNameStore, ColorNames } from "../../contracts";
import { sampleColorNames } from "../../dev/sampleColorNames";
import { messages } from "../../i18n";
import { ColorNamesProvider, useColorNames } from "./ColorNames";

afterEach(cleanup);

const t = messages("pt-BR");
let naming: ReturnType<typeof useColorNames>;

function Names() {
  naming = useColorNames(t);
  return <p>{`${naming.nameOf("yellow")}, ${naming.nameOf("green")}`}</p>;
}

const show = (backend: ColorNameStore) =>
  act(async () => void render(<ColorNamesProvider backend={backend}><Names /></ColorNamesProvider>));
const shown = () => screen.getByRole("paragraph").textContent;

it("calls a color by the name the user gave, and the others by their own", async () => {
  await show(sampleColorNames({ yellow: "Definição" }));
  expect(shown()).toBe("Definição, Verde");
  await act(() => naming.rename("green", "  Dúvida "));
  expect(shown()).toBe("Definição, Dúvida");
  await act(() => naming.rename("yellow", ""));
  expect(shown()).toBe("Amarelo, Dúvida");
});

it("keeps the names when one is refused", async () => {
  await show(sampleColorNames({ yellow: "Definição" }));
  await act(() => expect(naming.rename("yellow", "a".repeat(31))).rejects.toEqual({ code: "color_name_too_long" }));
  expect(shown()).toBe("Definição, Verde");
});

it("does not lose a change made while the list was on its way", async () => {
  let arrive = (_names: ColorNames) => {};
  const late = new Promise<ColorNames>((resolve) => (arrive = resolve));
  await show({ ...sampleColorNames(), getColorNames: () => late });
  await act(() => naming.rename("yellow", ""));
  await act(async () => arrive({ yellow: "Antigo", green: "Dúvida" }));
  expect(shown()).toBe("Amarelo, Dúvida");
});

it("shows the colors by their own names when the list never comes", async () => {
  await show({ ...sampleColorNames(), getColorNames: () => Promise.reject({ code: "database_error" }) });
  expect(shown()).toBe("Amarelo, Verde");
});
