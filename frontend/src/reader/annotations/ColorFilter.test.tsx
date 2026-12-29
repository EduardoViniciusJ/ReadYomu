import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sampleColorNames } from "../../dev/sampleColorNames";
import { messages } from "../../i18n";
import { ColorFilter } from "./ColorFilter";
import { ColorNamesProvider } from "./ColorNames";

afterEach(cleanup);

it("writes the name beside a named color, and leaves the others as only the color", async () => {
  const onPick = vi.fn();
  await act(async () => {
    render(
      <ColorNamesProvider backend={sampleColorNames({ yellow: "Definição" })}>
        <ColorFilter color="yellow" onPick={onPick} t={messages("pt-BR")} />
      </ColorNamesProvider>,
    );
  });
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["Todas", "Definição", "Verde", "Azul", "Rosa", "Laranja"]);
  expect(buttons.map((button) => button.textContent)).toEqual(["Todas", "Definição", "", "", "", ""]);
  expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false", "false", "false"]);
  for (const name of ["Definição", "Azul", "Todas"]) fireEvent.click(screen.getByRole("button", { name }));
  expect(onPick.mock.calls).toEqual([["yellow"], ["blue"], [null]]);
});
