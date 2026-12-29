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
const goTo = (section: string) => fireEvent.click(within(screen.getByRole("navigation", { name: /Seções|Sections/ })).getByRole("button", { name: section }));
const goToSettings = async (section?: string) => {
  await screen.findByRole("heading", { level: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
  if (section) goTo(section);
  return within(screenOfSettings());
};

describe("settings screen", () => {
  it("opens from the sidebar on General, with the eight sections on the left", async () => {
    open();
    const settings = await goToSettings();
    const nav = within(settings.getByRole("navigation", { name: "Seções das configurações" }));
    expect(nav.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Geral", "Aparência", "Leitura", "Voz", "Tradução", "IA", "Dados", "Sobre"]);
    expect(nav.getByRole("button", { name: "Geral" }).getAttribute("aria-current")).toBe("page");
    expect(settings.getByRole("combobox", { name: "Idioma" })).toBeTruthy();
    expect(settings.getByLabelText("Meta diária")).toBeTruthy();
    expect(settings.getByRole("heading", { level: 2, name: "Atualizações" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Configurações" })[0]?.getAttribute("aria-current")).toBe("true");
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
    const settings = await goToSettings("Aparência");
    fireEvent.change(settings.getByLabelText("Tema"), { target: { value: "light" } });
    await waitFor(() => expect(backend.setUiTheme).toHaveBeenCalledWith("light"));
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("readyomu-light"));
    goTo("Geral");
    fireEvent.change(settings.getByRole("combobox", { name: "Idioma" }), { target: { value: "en" } });
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Updates" })).toBeTruthy();
  });

  it("names the highlight colors under Reading, and restoring the section keeps the names", async () => {
    const sample = sampleBackend(0);
    const setColorName = vi.fn(sample.setColorName);
    open({}, { getColorNames: sample.getColorNames, setColorName });
    const settings = await goToSettings("Leitura");
    const block = within(settings.getByRole("region", { name: "Cores dos destaques" }));
    fireEvent.change(block.getByLabelText("Amarelo"), { target: { value: "Definição" } });
    await act(async () => void fireEvent.blur(block.getByLabelText("Amarelo")));
    expect(setColorName).toHaveBeenCalledWith("yellow", "Definição");
    await act(async () => void fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" })));
    const field = within(settings.getByRole("region", { name: "Cores dos destaques" })).getByLabelText<HTMLInputElement>("Amarelo");
    expect(field.value).toBe("Definição");
  });

  it("offers the theme of the brand first, the other three and the one of the system, and each changes the colors", async () => {
    const backend = open();
    const settings = await goToSettings("Aparência");
    const select = settings.getByLabelText("Tema") as HTMLSelectElement;
    expect([...select.options].map(({ text }) => text)).toEqual(["ReadYomu", "Claro", "Escuro", "Azul", "Igual ao Windows"]);
    expect(select.value).toBe("readyomu");
    fireEvent.change(select, { target: { value: "blue" } });
    await waitFor(() => expect(backend.setUiTheme).toHaveBeenCalledWith("blue"));
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("readyomu-blue"));
    fireEvent.change(select, { target: { value: "readyomu" } });
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("readyomu-navy"));
    goTo("Geral");
    fireEvent.change(settings.getByRole("combobox", { name: "Idioma" }), { target: { value: "en" } });
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    goTo("Appearance");
    expect([...(screen.getByLabelText("Theme") as HTMLSelectElement).options].map(({ text }) => text)).toEqual(["ReadYomu", "Light", "Dark", "Blue", "Same as Windows"]);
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

const type = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nas configurações" }), { target: { value: text } });

describe("search", () => {
  it("shows the matching groups of any section, accents aside", async () => {
    open();
    const settings = await goToSettings();
    type("regua");
    expect(settings.getByRole("heading", { level: 2, name: "Conforto" })).toBeTruthy();
    expect(settings.queryByRole("combobox", { name: "Idioma" })).toBeNull();
    expect(settings.queryByRole("button", { name: "Restaurar padrão" })).toBeNull();
    type("exportar");
    expect(settings.getByRole("button", { name: "Exportar notas…" })).toBeTruthy();
    goTo("Voz");
    expect(settings.getByRole("combobox", { name: "Velocidade" })).toBeTruthy();
  });

  it("says when nothing matches", async () => {
    open();
    const settings = await goToSettings();
    type("zzzz");
    expect(settings.getByText("Nenhum ajuste encontrado.")).toBeTruthy();
  });
});

describe("restore default", () => {
  it("brings the theme back and offers to undo", async () => {
    open();
    const settings = await goToSettings("Aparência");
    const theme = () => settings.getByLabelText("Tema") as HTMLSelectElement;
    fireEvent.change(theme(), { target: { value: "light" } });
    await waitFor(() => expect(theme().value).toBe("light"));
    fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" }));
    await waitFor(() => expect(theme().value).toBe("readyomu"));
    fireEvent.click(await settings.findByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(theme().value).toBe("light"));
    expect(settings.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("withdraws the offer when something else changes, and offers nothing when nothing did", async () => {
    open();
    const settings = await goToSettings("Aparência");
    fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" }));
    await act(async () => {});
    expect(settings.queryByRole("button", { name: "Desfazer" })).toBeNull();
    fireEvent.change(settings.getByLabelText("Tema"), { target: { value: "light" } });
    await act(async () => {});
    fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" }));
    await settings.findByRole("button", { name: "Desfazer" });
    fireEvent.change(settings.getByLabelText("Tema"), { target: { value: "blue" } });
    await waitFor(() => expect(settings.queryByRole("button", { name: "Desfazer" })).toBeNull());
  });

  it("starts the controls of the reading again from the restored values", async () => {
    open();
    const settings = await goToSettings("Leitura");
    const size = () => settings.getByRole("slider", { name: "Tamanho da letra" }) as HTMLInputElement;
    fireEvent.change(size(), { target: { value: "24" } });
    await waitFor(() => expect(size().value).toBe("24"));
    fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" }));
    await waitFor(() => expect(size().value).toBe("18"));
    fireEvent.click(await settings.findByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(size().value).toBe("24"));
  });
});

describe("the other sections", () => {
  it("keeps the reading choices when the screen is left", async () => {
    open();
    const settings = await goToSettings("Leitura");
    fireEvent.click(settings.getByRole("switch", { name: "Régua de leitura" }));
    await act(async () => {});
    goTo("Geral");
    goTo("Leitura");
    expect((settings.getByRole("switch", { name: "Régua de leitura" }) as HTMLInputElement).checked).toBe(true);
  });

  it("changes the letter of the terminal", async () => {
    const backend = open();
    const settings = await goToSettings("IA");
    fireEvent.click(settings.getByRole("button", { name: "Mais: Tamanho da letra do terminal" }));
    await waitFor(() => expect(document.documentElement.dataset.terminalFont).toBe("14"));
    expect((await backend.getState()).terminalFontSize).toBe(14);
  });

  it("saves the path of an AI program", async () => {
    const backend = open();
    const settings = await goToSettings("IA");
    const codex = within(settings.getByRole("group", { name: "Codex" }));
    fireEvent.click(codex.getByRole("button", { name: "Definir caminho: Codex" }));
    fireEvent.change(codex.getByRole("textbox"), { target: { value: "C:\\tools\\codex.exe" } });
    fireEvent.click(codex.getByRole("button", { name: "Salvar" }));
    await waitFor(async () => expect((await backend.getState()).ai.paths.codex).toBe("C:\\tools\\codex.exe"));
  });

  it("keeps a program's path behind a button, open only when saved or missing", async () => {
    open();
    const settings = await goToSettings("IA");
    const program = (name: string) => within(settings.getByRole("group", { name }));
    // The sample backend: Claude Code is ready and OpenCode is not installed.
    await waitFor(() => expect(program("OpenCode").getByRole("textbox")).toBeTruthy());
    expect(program("Claude Code").queryByRole("textbox")).toBeNull();
    fireEvent.click(program("Claude Code").getByRole("button", { name: "Definir caminho: Claude Code" }));
    expect(program("Claude Code").getByRole("textbox")).toBeTruthy();
  });

  it("opens the data folder, and says when it could not", async () => {
    const openDataDir = vi.fn(() => Promise.reject({ code: "data_folder_not_opened" }));
    open({}, { openDataDir });
    const settings = await goToSettings("Dados");
    fireEvent.click(settings.getByRole("button", { name: "Abrir a pasta de dados" }));
    expect((await settings.findByRole("alert")).textContent).toBe("Não foi possível abrir a pasta de dados.");
    expect(openDataDir).toHaveBeenCalledTimes(1);
  });

  it("shows the version and, on demand, the licenses", async () => {
    open();
    const settings = await goToSettings("Sobre");
    expect(settings.getByText(/Versão/)).toBeTruthy();
    fireEvent.click(settings.getByRole("button", { name: "Ver licenças" }));
    expect((await settings.findByLabelText("Licenças")).textContent).toContain("foliate-js");
  });
});

describe("the choices of the reader and of the interface", () => {
  it("chooses how to turn the pages of each format, and the bars", async () => {
    const backend = open();
    const settings = await goToSettings("Leitura");
    // One for EPUB and TXT, one for PDF, under "Virar páginas".
    expect(settings.getAllByRole("radiogroup", { name: "Modo" })).toHaveLength(2);
    fireEvent.click(settings.getByRole("switch", { name: "Barras sempre visíveis" }));
    await waitFor(async () => expect((await backend.getState()).readingSettings.barsAlwaysVisible).toBe(true));
    fireEvent.click(settings.getByRole("button", { name: "Restaurar padrão" }));
    await waitFor(async () => expect((await backend.getState()).readingSettings.barsAlwaysVisible).toBe(false));
  });

  it("offers the sizes of the interface, saying what stays as it is", async () => {
    const backend = open();
    const settings = await goToSettings("Aparência");
    const size = settings.getByRole("combobox", { name: "Tamanho da interface" }) as HTMLSelectElement;
    expect([...size.options].map(({ value }) => value)).toEqual(["90", "100", "110", "125", "150"]);
    expect(settings.getByText(/A letra do livro continua igual/)).toBeTruthy();
    fireEvent.change(size, { target: { value: "125" } });
    await waitFor(async () => expect((await backend.getState()).uiScale).toBe(125));
  });

  it.each([
    ["barras", "switch", "Barras sempre visíveis"],
    ["tamanho da interface", "combobox", "Tamanho da interface"],
    ["gradiente", "radiogroup", "Cores nas linhas"],
    ["3 cores", "radiogroup", "Cores nas linhas"],
  ])("finds %s by the search", async (typed, role, name) => {
    open();
    const settings = await goToSettings();
    type(typed);
    expect(settings.getByRole(role, { name })).toBeTruthy();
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
