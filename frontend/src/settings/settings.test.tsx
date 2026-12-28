import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, UpdateInfo } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";

afterEach(cleanup);

interface Options {
  enabled?: boolean;
  found?: UpdateInfo | null | Error;
}

function open({ enabled = true, found = null }: Options = {}, overrides: Partial<Backend> = {}) {
  const sample = sampleBackend(0);
  const backend: Backend = {
    ...sample,
    setCheckUpdates: vi.fn(sample.setCheckUpdates),
    setUiTheme: vi.fn(sample.setUiTheme),
    updatesEnabled: vi.fn(async () => enabled),
    checkUpdate: vi.fn(() => (found instanceof Error ? Promise.reject(found) : Promise.resolve(found))),
    ...overrides,
  };
  render(<App backend={backend} />);
  return backend;
}

const screenOfSettings = () => screen.getByRole("heading", { level: 1, name: "Configurações" }).closest("main") as HTMLElement;
const goToSettings = async () => {
  await screen.findByRole("heading", { level: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
  return within(screenOfSettings());
};

describe("settings screen", () => {
  it("opens from the sidebar, with the three sections and the version", async () => {
    open();
    const settings = await goToSettings();
    for (const name of ["Aparência", "Atualizações", "Sobre"]) {
      expect(settings.getByRole("heading", { level: 2, name })).toBeTruthy();
    }
    expect(settings.getAllByText(/Versão/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Configurações" }).getAttribute("aria-current")).toBe("true");
  });

  it("opens with Ctrl+, and goes back to the books from the sidebar", async () => {
    open();
    await screen.findByRole("heading", { level: 1 });
    // The title may show a moment before the screen listens to the keyboard.
    await act(async () => {});
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    expect(screenOfSettings()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Todos/ }));
    expect(screen.queryByRole("heading", { level: 1, name: "Configurações" })).toBeNull();
  });

  it("changes the language and the theme at once", async () => {
    const backend = open();
    const settings = await goToSettings();
    fireEvent.change(settings.getByLabelText("Tema"), { target: { value: "light" } });
    await waitFor(() => expect(backend.setUiTheme).toHaveBeenCalledWith("light"));
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("readyomu-light"));
    fireEvent.change(settings.getByLabelText("Idioma"), { target: { value: "en" } });
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Appearance" })).toBeTruthy();
  });

  it("offers the three themes and the one of the system, and blue changes the colors", async () => {
    const backend = open();
    const settings = await goToSettings();
    const select = settings.getByLabelText("Tema") as HTMLSelectElement;
    expect([...select.options].map(({ text }) => text)).toEqual(["Claro", "Escuro", "Azul", "Igual ao Windows"]);
    fireEvent.change(select, { target: { value: "blue" } });
    await waitFor(() => expect(backend.setUiTheme).toHaveBeenCalledWith("blue"));
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("readyomu-blue"));
  });

  it("turns the check on open off and on", async () => {
    const backend = open();
    const settings = await goToSettings();
    const toggle = settings.getByRole("checkbox", { name: "Procurar atualizações ao abrir" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(vi.mocked(backend.setCheckUpdates).mock.calls).toEqual([[false], [true]]);
  });

  it("shows no update and asks only when pressed", async () => {
    const backend = open({ found: null });
    const settings = await goToSettings();
    await waitFor(() => expect(backend.checkUpdate).toHaveBeenCalledTimes(1));
    fireEvent.click(await waitFor(() => enabledButton(settings)));
    expect(await settings.findByText("Você já está na versão mais recente.")).toBeTruthy();
    expect(backend.checkUpdate).toHaveBeenCalledTimes(2);
  });

  it("shows the version found and the notice to install it", async () => {
    open({ found: { version: "0.2.0", notes: null } });
    const settings = await goToSettings();
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Nova versão disponível:" })).toBeTruthy());
    fireEvent.click(await waitFor(() => enabledButton(settings)));
    expect(await settings.findByText("0.2.0")).toBeTruthy();
  });

  it("explains a failure instead of hiding it", async () => {
    open({ found: new Error("offline") });
    const settings = await goToSettings();
    fireEvent.click(await waitFor(() => enabledButton(settings)));
    expect((await settings.findByRole("alert")).textContent).toMatch(/.+/);
  });

  it("says that updates are off, and does not offer the search", async () => {
    open({ enabled: false });
    const settings = await goToSettings();
    expect(await settings.findByText("As atualizações estão desligadas nesta versão do app.")).toBeTruthy();
    const button = settings.getByRole("button", { name: "Procurar agora" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

const enabledButton = (settings: ReturnType<typeof within>) => {
  const button = settings.getByRole("button", { name: "Procurar agora" }) as HTMLButtonElement;
  if (button.disabled) throw new Error("not ready");
  return button;
};

describe("check on open", () => {
  it("does not ask when the user turned it off", async () => {
    const base = sampleBackend(0);
    const backend = open({}, { getState: async () => ({ ...(await base.getState()), checkUpdates: false }) });
    await screen.findByRole("heading", { level: 1 });
    await act(async () => {});
    expect(backend.checkUpdate).not.toHaveBeenCalled();
  });

  it("asks once when it is on, even if the choice changes later", async () => {
    const backend = open();
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(backend.checkUpdate).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
    const toggle = screen.getByRole("checkbox", { name: "Procurar atualizações ao abrir" });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await act(async () => {});
    expect(backend.checkUpdate).toHaveBeenCalledTimes(1);
  });
});
