import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReadingSettings } from "../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { LineColors } from "./LineColors";

afterEach(cleanup);

const t = messages("pt-BR");

function show(start: Partial<ReadingSettings> = {}) {
  let now: ReadingSettings = { ...DEFAULT_READING_SETTINGS, ...start };
  const Screen = () => {
    const [settings, setSettings] = useState(now);
    now = settings;
    return <LineColors settings={settings} change={(next) => setSettings({ ...settings, ...next })} t={t} />;
  };
  render(<Screen />);
  return { settings: () => now };
}

const mode = (name: string) => within(screen.getByRole("radiogroup", { name: "Cores nas linhas" })).getByRole<HTMLInputElement>("radio", { name });
const pairs = () => screen.queryByRole("radiogroup", { name: "Cores do gradiente" });
const trio = () => screen.queryByRole("group", { name: "As três cores" });

describe("the colors of the lines in the settings", () => {
  it("start off, with no color to choose", () => {
    show();
    expect(mode("Desligado").checked).toBe(true);
    expect([pairs(), trio()]).toEqual([null, null]);
  });

  it("show the pairs of the gradient, and keep the chosen one", () => {
    const { settings } = show();
    fireEvent.click(mode("Gradiente"));
    expect(settings().lineMode).toBe("gradient");
    expect(trio()).toBeNull();
    const options = within(pairs() as HTMLElement);
    expect(options.getAllByRole("radio")).toHaveLength(5);
    expect(options.getByRole<HTMLInputElement>("radio", { name: "Azul" }).checked).toBe(true);
    fireEvent.click(options.getByRole("radio", { name: "Terra" }));
    expect(settings().lineGradient).toBe("earth");
  });

  it("show the three colors, and change only the picked one", () => {
    const { settings } = show();
    fireEvent.click(mode("3 cores"));
    expect(settings().lineMode).toBe("three");
    expect(pairs()).toBeNull();
    fireEvent.input(screen.getByLabelText("2ª cor"), { target: { value: "#aa3355" } });
    expect(settings().lineTrio).toEqual(["#1d4ed8", "#aa3355", "#15803d"]);
  });

  it("keep the colors of each mode while another is chosen", () => {
    const { settings } = show({ lineMode: "three", lineGradient: "teal", lineTrio: ["#aa0000", "#005500", "#0000aa"] });
    fireEvent.click(mode("Gradiente"));
    fireEvent.click(mode("Desligado"));
    expect(settings()).toMatchObject({ lineMode: "off", lineGradient: "teal", lineTrio: ["#aa0000", "#005500", "#0000aa"] });
  });

  it("say when the page shows another tone, and keep the picked color", () => {
    const { settings } = show({ lineMode: "three" });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.input(screen.getByLabelText("1ª cor"), { target: { value: "#ffff00" } });
    expect(screen.getByRole("status").textContent).toBe(t.trioAdjusted);
    expect(settings().lineTrio[0]).toBe("#ffff00");
  });
});
