import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ColorNames } from "../../contracts";
import { sampleColorNames } from "../../dev/sampleColorNames";
import { messages } from "../../i18n";
import { ColorNamesProvider } from "./ColorNames";
import { ColorNamesForm, NameColors } from "./ColorNamesForm";

afterEach(cleanup);

async function open(names: ColorNames = {}) {
  const sample = sampleColorNames(names);
  const backend = { ...sample, setColorName: vi.fn(sample.setColorName) };
  const show = (form: boolean) => <ColorNamesProvider backend={backend}>{form && <ColorNamesForm t={messages("pt-BR")} />}</ColorNamesProvider>;
  const { rerender } = render(show(true));
  await act(async () => {});
  const toggle = (form: boolean) => act(async () => rerender(show(form)));
  return { save: backend.setColorName, close: () => toggle(false), reopen: () => toggle(true) };
}

const field = (color: string) => screen.getByLabelText<HTMLInputElement>(color);
const type = (color: string, value: string) => fireEvent.change(field(color), { target: { value } });
const leave = (color: string) => act(async () => void fireEvent.blur(field(color)));

it("has a field for each color, with the saved names", async () => {
  await open({ blue: "Ideia" });
  const values = ["Amarelo", "Verde", "Azul", "Rosa", "Laranja"].map((color) => field(color).value);
  expect(values).toEqual(["", "", "Ideia", "", ""]);
  expect(field("Azul").maxLength).toBe(30);
});

it("saves when the user leaves the field or presses Enter, and only what changed", async () => {
  const { save } = await open();
  await leave("Verde");
  expect(save).not.toHaveBeenCalled();
  type("Amarelo", " Definição ");
  await leave("Amarelo");
  // As Rust kept it.
  expect(field("Amarelo").value).toBe("Definição");
  type("Rosa", "Personagem");
  await act(async () => void fireEvent.keyDown(field("Rosa"), { key: "Enter" }));
  expect(save.mock.calls).toEqual([["yellow", " Definição "], ["pink", "Personagem"]]);
});

it("takes the name away with an empty field", async () => {
  const { save } = await open({ blue: "Ideia" });
  type("Azul", "");
  await leave("Azul");
  expect(save).toHaveBeenCalledWith("blue", "");
  expect(field("Azul").value).toBe("");
});

it("says why a name was refused and keeps what was typed", async () => {
  const { save } = await open({ blue: "Ideia" });
  save.mockRejectedValueOnce({ code: "invalid_color_name" });
  type("Azul", "Ide\u200bia");
  await leave("Azul");
  expect(screen.getByRole("alert").textContent).toContain("caracteres que não aparecem");
  expect(field("Azul").getAttribute("aria-invalid")).toBe("true");
  expect(field("Azul").value).toBe("Ide\u200bia");
  type("Azul", "Ideias");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("saves what was typed when the form closes first", async () => {
  const { save, close } = await open();
  type("Laranja", "Revisar");
  await close();
  expect(save.mock.calls).toEqual([["orange", "Revisar"]]);
});

it("keeps what was typed and the reason when the form closed before the refusal", async () => {
  const { save, close, reopen } = await open({ blue: "Ideia" });
  save.mockRejectedValueOnce({ code: "invalid_color_name" });
  type("Azul", "Ide\u200bia");
  await close();
  await reopen();
  expect(field("Azul").value).toBe("Ide\u200bia");
  expect(screen.getByRole("alert").textContent).toContain("caracteres que não aparecem");
});

it("goes back to the old name while the new one is still being saved, one save after the other", async () => {
  const { save } = await open({ blue: "Ideia" });
  let finish = () => {};
  save.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ blue: "Dúvida" }))));
  type("Azul", "Dúvida");
  await leave("Azul");
  type("Azul", "Ideia");
  await leave("Azul");
  // Two at once could end in any order.
  expect(save.mock.calls).toEqual([["blue", "Dúvida"]]);
  await act(async () => finish());
  expect(save.mock.calls).toEqual([["blue", "Dúvida"], ["blue", "Ideia"]]);
  expect(field("Azul").value).toBe("Ideia");
});

it("saves what is still being typed when the app is hidden", async () => {
  const { save } = await open();
  type("Verde", "Dúvida");
  const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  state.mockRestore();
  expect(save.mock.calls).toEqual([["green", "Dúvida"]]);
});

it("saves a moment after the typing stops: a page that is closing cannot save any more", async () => {
  const { save } = await open();
  vi.useFakeTimers();
  try {
    type("Verde", "Ideia");
    type("Verde", "Ideia ");
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(save.mock.calls).toEqual([["green", "Ideia "]]);
    // The user may go on: the space just typed stays until they leave the field.
    expect(field("Verde").value).toBe("Ideia ");
    await leave("Verde");
    expect(field("Verde").value).toBe("Ideia");
  } finally {
    vi.useRealTimers();
  }
});

describe("the pencil beside the filter", () => {
  const dialog = () => screen.queryByRole("dialog");
  const pencil = () => screen.getByRole("button", { name: "Dar nome às cores", hidden: true });
  const clickPencil = () => act(async () => void fireEvent.click(pencil()));
  const later = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  /** As the mouse does it: the field loses the focus first, and the library closes after the click. */
  const clickOutside = async () => {
    fireEvent.pointerDown(document.body);
    await act(async () => (document.activeElement as HTMLElement).blur());
    fireEvent.click(document.body);
    await later();
  };
  const write = (color: string, value: string) => {
    act(() => field(color).focus());
    type(color, value);
  };

  async function openPencil() {
    const sample = sampleColorNames({ blue: "Ideia" });
    const backend = { ...sample, setColorName: vi.fn(sample.setColorName) };
    render(<ColorNamesProvider backend={backend}><NameColors t={messages("pt-BR")} /></ColorNamesProvider>);
    await clickPencil();
    // The library listens to clicks outside only a moment later.
    await later();
    return backend.setColorName;
  }

  it("saves and closes with a click outside", async () => {
    const save = await openPencil();
    write("Azul", "Ideias");
    await clickOutside();
    expect(save.mock.calls).toEqual([["blue", "Ideias"]]);
    expect(dialog()).toBeNull();
  });

  it("stays open with the reason when the name is refused, and the next click closes it", async () => {
    const save = await openPencil();
    save.mockRejectedValueOnce({ code: "invalid_color_name" });
    write("Azul", "Ide\u200bia");
    await clickOutside();
    expect(dialog()).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("caracteres que não aparecem");
    expect(field("Azul").value).toBe("Ide\u200bia");
    await clickOutside();
    expect(dialog()).toBeNull();
    // Closed, it still says that a name was not saved, and nothing typed is lost.
    expect(screen.getByRole("alert").textContent).toContain("caracteres que não aparecem");
    expect(save).toHaveBeenCalledTimes(1);
    await clickPencil();
    expect(field("Azul").value).toBe("Ide\u200bia");
  });

  it("closes at once when the refused name was fixed", async () => {
    const save = await openPencil();
    save.mockRejectedValueOnce({ code: "invalid_color_name" });
    write("Azul", "Ide\u200bia");
    await clickOutside();
    write("Azul", "Ideias");
    await clickOutside();
    expect(dialog()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(save.mock.calls.at(-1)).toEqual(["blue", "Ideias"]);
  });
});
